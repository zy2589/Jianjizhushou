"""Export official ModelScope skin networks from a prepared local source snapshot.

Export-only dependencies: PyTorch and ONNX. They are excluded from the app.
"""
import argparse,sys,json,hashlib
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--snapshot',type=Path,required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
sys.path.insert(0,str(a.snapshot.resolve()))
# The official source imports its parent package only for this convolution.
f=a.snapshot/'source/inpainting_model/inpainting_unet.py'
s=f.read_text();s=s.replace('from modelscope.models.cv.skin_retouching.inpainting_model.gconv import \\\n    GatedConvBNActiv','from .gconv import GatedConvBNActiv');f.write_text(s)
import torch
from source.unet_deploy import UNet
from source.detection_model.detection_unet_in import DetectionUNet
from source.inpainting_model.inpainting_unet import RetouchingNet
torch.set_num_threads(4);a.output.mkdir(parents=True,exist_ok=True)
weights=torch.load(a.snapshot/'pytorch_model.pt',map_location='cpu',weights_only=False)
local=torch.load(a.snapshot/'joint_20210926.pth',map_location='cpu',weights_only=False)
models=[('retouch_generator.onnx',UNet(3,3,init_weights=False),weights['generator'],(torch.zeros(1,3,512,512),),['image']),
 ('local_detection.onnx',DetectionUNet(3,1,init_weights=False),local['detection_net'],(torch.zeros(1,3,768,768),),['image']),
 ('local_inpainting.onnx',RetouchingNet(4,3,init_weights=False),local['inpainting_net'],(torch.zeros(1,3,512,512),torch.ones(1,1,512,512)),['image','mask'])]
for name,net,state,inputs,names in models:
 net.load_state_dict(state);net.eval()
 torch.onnx.export(net,inputs,str(a.output/name),input_names=names,output_names=['output'],opset_version=17,dynamo=False,external_data=False)
 print(name,(a.output/name).stat().st_size,flush=True)
manifest={'version':'modelscope-skin-2','source':'iic/cv_unet_skin_retouching_torch','license':'Apache-2.0',
 'files':{name:hashlib.sha256((a.output/name).read_bytes()).hexdigest() for name,_,_,_,_ in models}}
(a.output/'models.json').write_text(json.dumps(manifest,indent=2))
