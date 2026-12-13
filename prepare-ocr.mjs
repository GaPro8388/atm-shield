import {mkdir,copyFile,readdir,rm} from 'node:fs/promises';
const dir='vendor/ocr';await rm(dir,{recursive:true,force:true});await mkdir(dir+'/core',{recursive:true});await mkdir(dir+'/lang',{recursive:true});
for(const f of ['tesseract.min.js','worker.min.js'])await copyFile('node_modules/tesseract.js/dist/'+f,dir+'/'+f);
for(const f of await readdir('node_modules/tesseract.js-core'))if(/\.wasm(?:\.js)?$/.test(f))await copyFile('node_modules/tesseract.js-core/'+f,dir+'/core/'+f);
for(const lang of ['eng','vie'])await copyFile('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz',dir+'/lang/'+lang+'.traineddata.gz');
for(const [pkg,name] of [['tesseract.js','tesseract'],['tesseract.js-core','core'],['@tesseract.js-data/eng','eng'],['@tesseract.js-data/vie','vie']]){for(const f of ['LICENSE','LICENSE.md','LICENSE.txt']){try{await copyFile('node_modules/'+pkg+'/'+f,dir+'/LICENSE-'+name+'.txt');break;}catch{}}}
