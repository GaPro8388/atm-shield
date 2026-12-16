import {mkdir,readdir,copyFile,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const root='vendor/vision';
await mkdir(root+'/wasm',{recursive:true});
for(const f of await readdir('node_modules/onnxruntime-web/dist')){
 if(/^ort-wasm.*\.(wasm|mjs)$/.test(f))await copyFile('node_modules/onnxruntime-web/dist/'+f,root+'/wasm/'+f);
}
for(const name of ['PP-OCRv6_small_det','PP-OCRv6_small_rec']){
 const file=name+'_onnx_infer.tar',url='https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/'+file;
 execFileSync('curl',['--fail','--location','--retry','3','--max-time','180','--max-filesize','90000000','--proto','=https','--proto-redir','=https','--output',root+'/'+file,url],{stdio:'inherit'});
 if((await stat(root+'/'+file)).size<10240)throw Error('Invalid model archive: '+file);
 const entries=execFileSync('tar',['-tf',root+'/'+file],{encoding:'utf8'});
 if(!entries.includes('inference.onnx')||!entries.includes('inference.yml'))throw Error('Invalid model content: '+file);
}
