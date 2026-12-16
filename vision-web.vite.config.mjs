import {defineConfig} from 'vite';
export default defineConfig({
 base:'./',
 build:{outDir:'vendor/vision',emptyOutDir:true,target:'es2022',
  lib:{entry:'vision-web-entry.js',formats:['es'],fileName:()=> 'engine.js'},
  assetsInlineLimit:0,minify:true}
});
