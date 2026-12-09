import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import draco3d from 'draco3dgltf';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await draco3d.createDecoderModule(),'draco3d.encoder':await draco3d.createEncoderModule()});
const [,,src,out,mode]=process.argv;const doc=await io.read(src);
if(mode==='decode'){for(const e of doc.getRoot().listExtensionsUsed())if(e.extensionName==='KHR_draco_mesh_compression')e.dispose();}
else{const {draco}=await import('@gltf-transform/functions');await doc.transform(draco({method:'edgebreaker'}));}
await io.write(out,doc);console.log('wrote',out);
