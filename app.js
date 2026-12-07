const $ = (id) => document.getElementById(id);
const fileInput = $("fileInput");
const dropzone = $("dropzone");
let selectedFile = null, ffmpeg = null, outputUrl = null, outputName = "alaa-max-prepared.mp4";
$("year").textContent = new Date().getFullYear();

function fmtBytes(bytes){
  if(!Number.isFinite(bytes)) return "—";
  const units=["B","KB","MB","GB"]; let i=0,n=bytes;
  while(n>=1024 && i<units.length-1){n/=1024;i++}
  return `${n.toFixed(i===0?0:1)} ${units[i]}`;
}
function showError(message){ $("errorBox").textContent=message; $("errorBox").hidden=false; }
function clearError(){ $("errorBox").hidden=true; $("errorBox").textContent=""; }
function resetOutput(){
  if(outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl=null; $("result").hidden=true;
}
function clearFile(){
  selectedFile=null; fileInput.value=""; $("fileCard").hidden=true;
  $("analysis").hidden=true; $("processBtn").disabled=true;
  $("progressWrap").hidden=true; clearError(); resetOutput();
}
$("removeFile").addEventListener("click", clearFile);

function setProgress(p, text){
  $("progressWrap").hidden=false;
  $("progressBar").style.width=`${p}%`;
  $("progressPercent").textContent=`${Math.round(p)}%`;
  $("progressText").textContent=text;
}
function parseRate(rate){
  if(!rate || rate==="0/0") return "غير متاح";
  const [a,b]=rate.split("/").map(Number);
  if(!b) return rate;
  const v=a/b; return `${Number(v.toFixed(3))} FPS`;
}
function durationText(seconds){
  if(!Number.isFinite(seconds)) return "—";
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=Math.floor(seconds%60);
  return [h,m,s].map(x=>String(x).padStart(2,"0")).join(":");
}
function selectFile(file){
  if(!file) return;
  clearError(); resetOutput();
  if(!(/\.(mp4|mov|m4v|mkv|webm)$/i.test(file.name) || file.type.startsWith("video/"))){
    showError("صيغة الملف غير مدعومة. اختر فيديو بصيغة MP4 أو MOV أو M4V."); return;
  }
  selectedFile=file;
  $("fileName").textContent=file.name;
  $("fileSize").textContent=fmtBytes(file.size);
  $("fileCard").hidden=false;
  $("analysis").hidden=false;
  $("probeStatus").textContent="جاهز للفحص";
  $("resolution").textContent="سيظهر بعد التحليل";
  $("fps").textContent="سيظهر بعد التحليل";
  $("codec").textContent="سيظهر بعد التحليل";
  $("audio").textContent="سيظهر بعد التحليل";
  $("duration").textContent="—";
  $("sizeSpec").textContent=fmtBytes(file.size);
  $("processBtn").disabled=false;
  $("progressWrap").hidden=true;
}
fileInput.addEventListener("change",e=>selectFile(e.target.files?.[0]));
["dragenter","dragover"].forEach(ev=>dropzone.addEventListener(ev,e=>{e.preventDefault();dropzone.classList.add("drag")}));
["dragleave","drop"].forEach(ev=>dropzone.addEventListener(ev,e=>{e.preventDefault();dropzone.classList.remove("drag")}));
dropzone.addEventListener("drop",e=>selectFile(e.dataTransfer?.files?.[0]));

async function loadEngine(){
  if(ffmpeg) return ffmpeg;
  $("progressHint").textContent="يتم تحميل محرك معالجة الفيديو لأول مرة. يلزم اتصال بالإنترنت.";
  const { FFmpeg } = await import("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js");
  const { toBlobURL } = await import("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js");
  ffmpeg = new FFmpeg();
  ffmpeg.on("log", ({message})=>{
    const m=message.match(/Duration: (\d+):(\d+):([\d.]+)/);
    if(m){ const d=+m[1]*3600 + +m[2]*60 + +m[3]; $("duration").textContent=durationText(d); }
    const v=message.match(/Video: ([^,]+)/);
    if(v) $("codec").textContent=v[1].trim().slice(0,32);
    const a=message.match(/Audio: ([^,]+)/);
    if(a) $("audio").textContent=a[1].trim().slice(0,32);
    const r=message.match(/(\d{2,5})x(\d{2,5})/);
    if(r) $("resolution").textContent=`${r[1]} × ${r[2]}`;
    const fps=message.match(/([\d.]+) fps/);
    if(fps) $("fps").textContent=`${fps[1]} FPS`;
  });
  const base="https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
  const coreURL=await toBlobURL(`${base}/ffmpeg-core.js`,"text/javascript");
  const wasmURL=await toBlobURL(`${base}/ffmpeg-core.wasm`,"application/wasm");
  await ffmpeg.load({coreURL,wasmURL});
  return ffmpeg;
}
function safeName(name){
  const stem=name.replace(/\.[^.]+$/,"").replace(/[^\p{L}\p{N}_-]+/gu,"-").slice(0,70) || "video";
  return `${stem}-alaa-max.mp4`;
}
async function prepare(){
  if(!selectedFile) return;
  clearError(); resetOutput();
  $("processBtn").disabled=true;
  setProgress(2,"بدء تشغيل محرك الفيديو...");
  try{
    // Browser memory is limited, especially on iPhone. Warn rather than pretending every file is safe.
    if(selectedFile.size > 700*1024*1024){
      throw new Error("حجم الملف أكبر من 700MB. قد لا تتوفر ذاكرة كافية للمعالجة داخل متصفح الهاتف. جرّب نسخة أصغر أو جهازاً بذاكرة أكبر.");
    }
    const engine=await loadEngine();
    setProgress(15,"قراءة الفيديو من جهازك...");
    const ext=(selectedFile.name.split(".").pop()||"mov").toLowerCase().replace(/[^a-z0-9]/g,"");
    const inputName=`input.${ext}`;
    outputName=safeName(selectedFile.name);
    await engine.writeFile(inputName,new Uint8Array(await selectedFile.arrayBuffer()));
    setProgress(45,"تحليل المسارات وتجهيز الحاوية...");
    // Stream copy: no video/audio re-encoding. Unsupported stream/container combinations fail safely.
    const code=await engine.exec(["-i",inputName,"-map","0","-c","copy","-movflags","+faststart",outputName]);
    if(code!==0) throw new Error("تعذر نقل المسارات إلى MP4 دون إعادة ترميز. قد يحتوي الفيديو على ترميز أو مسار غير متوافق. لم يتم إجراء تحويل يقلل الجودة.");
    setProgress(88,"استخراج الملف النهائي...");
    const data=await engine.readFile(outputName);
    const blob=new Blob([data],{type:"video/mp4"});
    outputUrl=URL.createObjectURL(blob);
    $("downloadBtn").href=outputUrl;
    $("downloadBtn").download=outputName;
    $("resultDetails").textContent=`الحجم النهائي: ${fmtBytes(blob.size)} — وضع Stream Copy`;
    $("result").hidden=false;
    setProgress(100,"اكتمل التجهيز.");
    $("progressHint").textContent="تم إنشاء نسخة MP4. افحص تشغيلها والصوت قبل النشر.";
    try{await engine.deleteFile(inputName);await engine.deleteFile(outputName)}catch{}
  }catch(err){
    showError((err?.message||String(err))+" إذا كنت تستخدم iPhone، جرّب Safari مع إغلاق التطبيقات الأخرى وتوفير مساحة كافية.");
    $("progressText").textContent="لم تكتمل العملية";
    $("progressHint").textContent="لم يتم تعديل الملف الأصلي.";
  }finally{$("processBtn").disabled=!selectedFile}
}
$("processBtn").addEventListener("click",prepare);
$("openBtn").addEventListener("click",()=>{if(outputUrl) window.open(outputUrl,"_blank","noopener")});

let deferredPrompt;
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredPrompt=e;$("installBtn").hidden=false});
$("installBtn").addEventListener("click",async()=>{if(!deferredPrompt)return;deferredPrompt.prompt();await deferredPrompt.userChoice;deferredPrompt=null;$("installBtn").hidden=true});
if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
}
$("langBtn").addEventListener("click",()=>{
  alert("واجهة اللغة الإنجليزية قيد الإعداد. / English interface is planned for a future update.");
});
