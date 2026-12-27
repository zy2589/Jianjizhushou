"""Offline portrait video worker: ModelScope blend/inpainting ONNX and FFmpeg.

No model download, cloud upload, whitening or geometry modification at runtime.
"""
from __future__ import annotations
import json,math,os,signal,subprocess,sys
from fractions import Fraction
from pathlib import Path
import cv2
import numpy as np
import onnxruntime as ort

VERSION='portrait-tracked-5'
def emit(**data):print(json.dumps(data,ensure_ascii=False),flush=True)
def bounded(value,default=.4):
 try:
  number=float(value)
  return min(1.,max(0.,number)) if math.isfinite(number) else default
 except (TypeError,ValueError):return default

def overlap(a,b):
 x=max(0,min(a[0]+a[2],b[0]+b[2])-max(a[0],b[0]));y=max(0,min(a[1]+a[3],b[1]+b[3])-max(a[1],b[1]))
 return x*y/max(1,a[2]*a[3]+b[2]*b[3]-x*y)

def affine_points(points,matrix):
 return np.asarray(points,dtype=np.float32)@matrix[:,:2].T+matrix[:,2]

def aligned_field(field,old_roi,new_roi,matrix,size):
 """Warp model fields, never previous RGB pixels, to avoid motion ghosts."""
 if field is None or matrix is None or old_roi is None:return None
 ox,oy,ow,oh=old_roi;nx,ny,nw,nh=new_roi
 old=np.array([[ow/size,0,ox],[0,oh/size,oy],[0,0,1]],np.float32)
 new=np.array([[size/nw,0,-nx*size/nw],[0,size/nh,-ny*size/nh],[0,0,1]],np.float32)
 motion=np.vstack([matrix,[0,0,1]])
 transform=(new@motion@old)[:2].astype(np.float32)
 warped=cv2.warpAffine(field,transform,(size,size),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
 valid=cv2.warpAffine(np.ones(field.shape[:2],np.float32),transform,(size,size),flags=cv2.INTER_LINEAR)
 return warped,valid

class FaceTracker:
 """Motion-predicted detections with a short, verified optical-flow hold."""
 def __init__(self,detector):self.detector=detector;self.gray=None;self.faces=[];self.serial=0
 def update(self,bgr):
  h,w=bgr.shape[:2];ratio=min(1.,640/max(w,h));small=cv2.resize(bgr,(max(1,round(w*ratio)),max(1,round(h*ratio))))
  gray=cv2.cvtColor(small,cv2.COLOR_BGR2GRAY)
  if self.gray is not None and (self.gray.shape!=gray.shape or np.mean(np.abs(cv2.resize(gray,(32,32),interpolation=cv2.INTER_AREA).astype(float)-cv2.resize(self.gray,(32,32),interpolation=cv2.INTER_AREA)))>32):self.faces=[];self.gray=None
  predicted=[]
  if self.gray is not None:
   for previous in self.faces:
    points=previous['points'].astype(np.float32)*ratio
    tracked,status,_=cv2.calcOpticalFlowPyrLK(self.gray,gray,points[:,None],None,winSize=(25,25),maxLevel=3)
    if tracked is None:continue
    back,back_status,_=cv2.calcOpticalFlowPyrLK(gray,self.gray,tracked,None,winSize=(25,25),maxLevel=3)
    if back is None:continue
    valid=(status.ravel()>0)&(back_status.ravel()>0)&(np.linalg.norm(back[:,0]-points,axis=1)<1.5)
    if valid.sum()<3:continue
    matrix,inliers=cv2.estimateAffinePartial2D(points[valid],tracked[:,0][valid],method=cv2.RANSAC,ransacReprojThreshold=2)
    if matrix is None or inliers.sum()<3:continue
    scale=float(np.hypot(matrix[0,0],matrix[1,0]));angle=abs(math.atan2(matrix[1,0],matrix[0,0]))
    if not .8<scale<1.25 or angle>.35:continue
    matrix[:,2]/=ratio
    x,y,bw,bh=previous['box'];corners=affine_points([[x,y],[x+bw,y],[x,y+bh],[x+bw,y+bh]],matrix)
    lo=corners.min(0);hi=corners.max(0);box=np.r_[lo,hi-lo]
    if np.linalg.norm((box[:2]+box[2:]/2)-(previous['box'][:2]+previous['box'][2:]/2))>max(bw,bh)*.4:continue
    predicted.append({**previous,'box':box,'points':affine_points(previous['points'],matrix),'motion':matrix})
  self.detector.setInputSize((small.shape[1],small.shape[0]));_,detections=self.detector.detect(small)
  current=[];used=set()
  for row in [] if detections is None else detections:
   box=np.asarray(row[:4],dtype=float)/ratio;points=np.asarray(row[4:14],dtype=np.float32).reshape(5,2)/ratio
   if min(box[2:])<45:continue
   match=max((item for item in predicted if item['id'] not in used),key=lambda item:overlap(box,item['box']),default=None)
   if match is not None and overlap(box,match['box'])>.5 and np.mean(np.linalg.norm(points-match['points'],axis=1))<max(box[2:])*.15:
    # The prediction already follows motion; filtering only measurement noise
    # avoids the lag of smoothing against yesterday's fixed coordinates.
    box=box*.4+match['box']*.6;points=points*.4+match['points']*.6;identifier=match['id'];used.add(identifier)
    old=next(item for item in self.faces if item['id']==identifier)
    motion,_=cv2.estimateAffinePartial2D(old['points'].astype(np.float32),points.astype(np.float32),method=cv2.LMEDS)
   else:self.serial+=1;identifier=self.serial;motion=None
   current.append({'id':identifier,'box':box,'points':points,'motion':motion,'missed':0,'confidence':1.})
  for item in predicted:
   if item['id'] not in used and not any(overlap(item['box'],face['box'])>.3 for face in current) and item['missed']<3:
    current.append({**item,'missed':item['missed']+1,'confidence':.85**(item['missed']+1)})
  self.gray=gray;self.faces=current
  return current

class PortraitEngine:
 def __init__(self,model_dir,options):
  self.options=options;self.previous=[]
  self.detector=cv2.FaceDetectorYN.create(str(Path(model_dir)/'face_detection_yunet_2023mar.onnx'),'',(320,320),.7,.3,100)
  self.tracker=FaceTracker(self.detector)
  settings=ort.SessionOptions();settings.intra_op_num_threads=4;settings.inter_op_num_threads=1
  settings.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_ALL
  self.models={}
  for key,name in [('smooth','retouch_generator.onnx'),('detect','local_detection.onnx'),('inpaint','local_inpainting.onnx')]:
   if key=='smooth' and not options.get('smoothing'):continue
   if key!='smooth' and not options.get('blemish'):continue
   self.models[key]=ort.InferenceSession(str(Path(model_dir)/name),sess_options=settings,providers=['CPUExecutionProvider'])
 def infer(self,key,*inputs):
  session=self.models[key]
  return session.run(None,{spec.name:value.astype(np.float32) for spec,value in zip(session.get_inputs(),inputs)})[0]
 def frame(self,bgr):
  smoothing_strength=bounded(self.options.get('smoothingStrength',self.options.get('strength')))
  blemish_strength=bounded(self.options.get('blemishStrength',self.options.get('strength')))
  if (not self.options.get('smoothing') or smoothing_strength==0) and (not self.options.get('blemish') or blemish_strength==0):return bgr.copy(),0
  h,w=bgr.shape[:2];output=bgr.copy();current=[];count=0
  for face in self.tracker.update(bgr):
   box=face['box'];points=face['points'];motion=face['motion']
   previous=next((entry for entry in self.previous if entry['id']==face['id']),None)
   x,y,bw,bh=box;left=max(0,int(x-bw*.18));top=max(0,int(y-bh*.12));right=min(w,int(x+bw*1.18));bottom=min(h,int(y+bh*1.12))
   if right<=left or bottom<=top:continue
   original=bgr[top:bottom,left:right];rgb=cv2.cvtColor(original,cv2.COLOR_BGR2RGB).astype(np.float32)/255.;result=rgb.copy()
   rh,rw=rgb.shape[:2];tensor=lambda image,size:cv2.resize(image,(size,size)).transpose(2,0,1)[None]*2-1
   probability=None;blend_field=None;roi=(left,top,rw,rh)
   if self.options.get('blemish') and blemish_strength>0:
    logits=self.infer('detect',tensor(rgb,768))[0,0];probability=1/(1+np.exp(-np.clip(logits,-30,30)))
    aligned=aligned_field(previous.get('mask'),previous.get('roi'),roi,motion,768) if previous else None
    if aligned is not None:
     warped,valid=aligned;probability=probability*(1-.35*valid)+warped*.35*valid
    blemish=(probability>.5).astype(np.float32)
    # Protect the eyes and mouth, using actual detector landmarks.
    for px,py in [*points[:2],*points[3:]]:
     cv2.circle(blemish,(round((px-left)/rw*768),round((py-top)/rh*768)),36,0,-1)
    # Keep localized spots when a detector also marks a large non-skin area;
    # never toggle the whole face on/off at a global mask-area threshold.
    labels_count,labels,stats,_=cv2.connectedComponentsWithStats(blemish.astype(np.uint8))
    accepted=np.zeros(labels_count,np.float32);budget=round(768*768*.04)
    scores=np.bincount(labels.ravel(),weights=probability.ravel(),minlength=labels_count)/np.maximum(1,stats[:,4])
    candidates=[index for index in range(1,labels_count) if 3<=stats[index,4]<=768*768*.012]
    for index in sorted(candidates,key=lambda index:float(scores[index]),reverse=True):
     if stats[index,4]>budget:continue
     accepted[index]=1;budget-=stats[index,4]
    blemish=accepted[labels]
    if np.any(blemish):
     blemish=cv2.GaussianBlur(cv2.dilate(blemish,np.ones((3,3),np.uint8)),(5,5),0)
     clean=1-cv2.resize(blemish,(512,512))[None,None];image=tensor(rgb,512)
     repaired=self.infer('inpaint',image*clean,clean)[0].transpose(1,2,0)*.5+.5
     blend=cv2.resize(blemish,(rw,rh))[...,None]*blemish_strength
     result=result*(1-blend)+cv2.resize(repaired,(rw,rh))*blend
   if self.options.get('smoothing') and smoothing_strength>0:
    mg=self.infer('smooth',tensor(result,512))[0].transpose(1,2,0)
    aligned=aligned_field(previous.get('blend'),previous.get('roi'),roi,motion,512) if previous else None
    if aligned is not None:
     warped,valid=aligned;valid=valid[...,None];mg=mg*(1-.3*valid)+warped*.3*valid
    blend_field=mg.copy();mg=cv2.resize(mg,(rw,rh));amount=smoothing_strength
    mg=(mg-.5)*amount+.5
    result=(1-2*mg)*result*result+2*mg*result
    # Reduce fine skin texture without moving contours or changing skin colour.
    # Landmark exclusions preserve eyes, brows, nostrils and lips.
    yy,xx=np.mgrid[:rh,:rw]
    mask=np.clip((1-((xx-(x+bw*.5-left))/(bw*.48))**2-((yy-(y+bh*.52-top))/(bh*.55))**2)*5,0,1).astype(np.float32)
    local_points=points-[left,top]
    for index,(px,py) in enumerate(local_points):
     axes=(max(2,round(bw*(.17 if index<2 else .11))),max(2,round(bh*(.11 if index<2 else .075))))
     cv2.ellipse(mask,(round(px),round(py)),axes,0,0,360,0,-1)
    mask=cv2.GaussianBlur(mask,(0,0),max(1,bw*.015))[...,None]
    smooth=cv2.bilateralFilter(result.astype(np.float32),9,.09,max(3,bw*.025))
    result+=(smooth-result)*mask*(amount*.88)
   yy,xx=np.mgrid[:rh,:rw];edge=np.minimum.reduce([xx/ max(1,rw*.14),(rw-1-xx)/max(1,rw*.14),yy/max(1,rh*.14),(rh-1-yy)/max(1,rh*.14)])
   fade=np.clip(edge,0,1)[...,None]*face['confidence'];result=rgb+(result-rgb)*fade
   output[top:bottom,left:right]=cv2.cvtColor(np.uint8(np.clip(result*255,0,255)),cv2.COLOR_RGB2BGR)
   current.append({'id':face['id'],'box':box,'roi':roi,'mask':probability,'blend':blend_field});count+=1
  self.previous=current
  return output,count

def read_exact(stream,length):
 chunks=[];remaining=length
 while remaining:
  chunk=stream.read(remaining)
  if not chunk:break
  chunks.append(chunk);remaining-=len(chunk)
 data=b''.join(chunks)
 if data and len(data)!=length:raise RuntimeError('视频帧数据不完整')
 return data

def process_video(config):
 source=Path(config['inputPath']);output=Path(config['outputPath']);ffmpeg=config['ffmpeg'];ffprobe=config['ffprobe'];options=config['options']
 metadata=json.loads(subprocess.check_output([ffprobe,'-v','error','-show_streams','-show_format','-of','json',str(source)]))
 video=next(s for s in metadata['streams'] if s['codec_type']=='video');w,h=int(video['width']),int(video['height'])
 rotation=next((abs(int(s.get('rotation',0)))%180 for s in video.get('side_data_list',[]) if 'rotation'in s),0)
 if rotation==90:w,h=h,w
 w+=w%2;h+=h%2
 fps=30
 for value in [video.get('avg_frame_rate'),video.get('r_frame_rate')]:
  try:
   candidate=float(Fraction(value))
   if math.isfinite(candidate) and candidate>0:fps=candidate;break
  except (TypeError,ValueError,ZeroDivisionError):pass
 duration=float(metadata['format']['duration']);start=max(0,float(config.get('start',0)));end=min(duration,float(config.get('end',duration)))
 if end<=start:raise ValueError('所选视频没有有效处理范围')
 preview=bool(config.get('preview'));decode_start=start if preview else 0;length=min(3,end-start) if preview else duration
 engine=PortraitEngine(config['modelDirectory'],options) if options.get('smoothing') or options.get('blemish') else None
 strength=bounded(options.get('qualityStrength',options.get('strength')))
 quality=f'hqdn3d={strength*2:.4f}:{strength*1.5:.4f}:{strength*3:.4f}:{strength*2.5:.4f},deblock=filter=weak:alpha={strength*.05:.5f}:beta={strength*.05:.5f}:gamma={strength*.05:.5f}:delta={strength*.05:.5f},unsharp=5:5:{strength*.24:.4f}:5:5:0'
 filters=[f'fps={fps:.8f}',f'scale={w}:{h}']
 # Quality repair has the same selected range as portrait repair.
 if options.get('quality') and strength>0:filters.append(quality+('' if preview else f":enable='between(t,{start:.6f},{end:.6f})'"))
 # The quality chain's timeline enable is applied per filter, not just its last filter.
 if options.get('quality') and strength>0 and not preview:
  filters=filters[:2]+[part+f":enable='between(t,{start:.6f},{end:.6f})'" for part in quality.split(',')]
 temporary=Path(config.get('temporaryPath') or output.with_suffix('.partial.mp4'));output.parent.mkdir(parents=True,exist_ok=True)
 decode=subprocess.Popen([ffmpeg,'-v','error','-nostdin','-ss',str(decode_start),'-i',str(source),'-t',str(length),'-vf',','.join(filters),'-f','rawvideo','-pix_fmt','bgr24','pipe:1'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 encode=subprocess.Popen([ffmpeg,'-y','-v','error','-nostdin','-f','rawvideo','-pix_fmt','bgr24','-s',f'{w}x{h}','-r',str(fps),'-i','pipe:0','-ss',str(decode_start),'-i',str(source),'-map','0:v:0','-map','1:a:0?','-c:v','libx264','-preset','veryfast','-crf','18','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-t',str(length),'-shortest','-movflags','+faststart',str(temporary)],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
 frames=faces=0
 try:
  while data:=read_exact(decode.stdout,w*h*3):
   image=np.frombuffer(data,np.uint8).reshape(h,w,3);time=decode_start+frames/fps
   if engine is not None and start<=time<end:
    image,count=engine.frame(image);faces+=count
   encode.stdin.write(image.tobytes());frames+=1
   if frames%5==0:emit(progress=min(.98,frames/max(1,length*fps)),frames=frames,faceFrames=faces)
  encode.stdin.close()
  decoder_error=decode.stderr.read().decode(errors='replace');encoder_error=encode.stderr.read().decode(errors='replace')
  if decode.wait()!=0:raise RuntimeError(decoder_error[-1500:])
  if encode.wait()!=0:raise RuntimeError(encoder_error[-1500:])
  if not frames:raise RuntimeError('视频没有可处理的帧')
  temporary.replace(output)
  return {'path':str(output),'duration':frames/fps,'width':w,'height':h,'fps':fps,'sourceStart':decode_start,'faceFrames':faces,'frames':frames,'modelVersion':VERSION}
 finally:
  for child in [decode,encode]:
   if child.poll() is None:child.kill();child.wait()
  temporary.unlink(missing_ok=True)

def main(argv=None):
 args=argv if argv is not None else sys.argv[1:]
 def stop(_signum,_frame):raise InterruptedError('画面修复已取消')
 signal.signal(signal.SIGTERM,stop)
 try:
  config=json.loads(Path(args[0]).read_text());emit(progress=.01,stage='loading-models');result=process_video(config);emit(progress=1,result=result)
 except Exception as error:
  emit(error=str(error));raise SystemExit(1)
if __name__=='__main__':main()
