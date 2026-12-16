import {PaddleOCR} from '@paddleocr/paddleocr-js';
const root=new URL('./',import.meta.url);
export async function createVisionEngine(){
 return PaddleOCR.create({
  lang:'vi',ocrVersion:'PP-OCRv6',
  textDetectionModelName:'PP-OCRv6_small_det',
  textRecognitionModelName:'PP-OCRv6_small_rec',
  textDetectionModelAsset:{url:new URL('PP-OCRv6_small_det_onnx_infer.tar',root).href},
  textRecognitionModelAsset:{url:new URL('PP-OCRv6_small_rec_onnx_infer.tar',root).href},
  textDetectionBatchSize:1,textRecognitionBatchSize:4,worker:false,
  ortOptions:{backend:'wasm',numThreads:1,simd:true,wasmPaths:new URL('wasm/',root).href}
 });
}
