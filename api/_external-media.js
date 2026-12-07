// Documented media adapters; never forward provider credentials to asset hosts.
export const externalBases={higgsfield:'https://api.higgsfield.ai',heygen:'https://api.heygen.com',kling:'https://api-singapore.klingai.com'};
const modelIds={higgsfield:'bytedance/seedance-2.0/image-to-video',heygen:'heygen-video-1',kling:'kling-3.0'};
export function externalModels(p){return [{providerID:p,id:modelIds[p],name:{higgsfield:'Seedance 2.0 (Higgsfield)',heygen:'HeyGen Video 1',kling:'Kling 3.0'}[p],type:'video',adapter:true,available:true,enabled:true,capabilities:{nativeAudio:true}}]}
export async function externalCatalog(p,call){
 if(p==='heygen')await call('/v3/users/me');
 if(p==='higgsfield')await call('/files/generate-upload-url',{content_type:'image/png'});
 if(p==='kling'){const r=await call('/tasks?task_ids=000000000000000000');if(r.code!==undefined&&r.code!==0)throw new Error('Kling account validation failed: '+String(r.message||r.code).slice(0,150))}
}
function assetURL(raw,need){
 let u;try{u=new URL(raw)}catch{need(false,'Invalid provider asset URL',502)}
 // No arbitrary proxy, redirects, IP literals, userinfo, custom ports or credentials.
 const allowed=['x.ai','heygen.ai','heygen.com','higgsfield.ai','higgsfield.com','klingai.com','kling.ai','kwai.net','kwaicdn.com','amazonaws.com','storage.googleapis.com','cloudfront.net','r2.cloudflarestorage.com','r2.dev','fal.media','fal.ai','cloudflare.com'];
 need(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&allowed.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)),'Unsupported provider asset host',502);return u.href;
}
async function mediaBytes(fetcher,url,need){
 const q=await fetcher(assetURL(url,need),{redirect:'error',signal:AbortSignal.timeout(120000)});
 need(q.ok,'Provider media download failed',502);
 const len=Number(q.headers.get('content-length')||0);need(len<=100*1024*1024,'Video exceeds download limit',413);
 const b=Buffer.from(await q.arrayBuffer());need(b.length>0&&b.length<=100*1024*1024,'Invalid video output size',502);
 need(b.subarray(4,8).toString()==='ftyp','Provider returned non-MP4 media',502);return b;
}
export async function externalMedia({p,d,call,fetcher,need,inlineImage,jobId,classify}){
 if(d.action==='image'&&p==='grok'){
  need(classify(p,{id:d.model})?.type==='image','Unsupported Grok image model');
  need(typeof d.prompt==='string'&&d.prompt.length>0&&d.prompt.length<=100000,'Invalid image prompt');
  const r=await call('/images/generations',{model:d.model,prompt:d.prompt,aspect_ratio:'9:16',response_format:'b64_json',n:1});
  const data=r.data?.[0]?.b64_json;need(data&&data.length<=3800000,'Missing or oversized image output',502);return {data,mime:'image/jpeg'};
 }
 if(d.action==='video'){
  need(p==='grok'?classify(p,{id:d.model})?.type==='video':d.model===modelIds[p],'Unsupported video model');
  need(typeof d.prompt==='string'&&d.prompt.length>0&&d.prompt.length<=100000,'Invalid video prompt');
  const min=p==='heygen'?5:p==='higgsfield'?4:3;need(Number.isInteger(d.seconds)&&d.seconds>=min&&d.seconds<=10,'Unsupported clip duration for '+p);
  const ref=inlineImage(d.reference);let r,id;
  if(p==='grok'){r=await call('/videos/generations',{model:d.model,prompt:d.prompt,image:{url:d.reference},duration:d.seconds,aspect_ratio:'9:16',resolution:'720p'});id=r.request_id}
  if(p==='kling'){need(['image/png','image/jpeg'].includes(ref.mime),'Kling requires PNG or JPEG');need(d.prompt.length<=3072,'Kling prompt exceeds 3072 characters');r=await call('/image-to-video/kling-3.0',{contents:[{type:'prompt',text:d.prompt},{type:'first_frame',url:ref.data}],settings:{resolution:'1080p',duration:d.seconds,audio:'on',multi_shot:false}});need(r.code===undefined||r.code===0,'Kling rejected generation',502);id=r.data?.task_id||r.data?.id}
  if(p==='heygen'){r=await call('/v3/models/videos',{model:d.model,mode:'image_to_video',prompt:d.prompt,image:{type:'base64',media_type:ref.mime,data:ref.data},duration:d.seconds,resolution:'768p',prompt_enhancement:'disabled'});id=r.data?.video_id||r.video_id||r.data?.id||r.id}
  if(p==='higgsfield'){
   const u=await call('/files/generate-upload-url',{content_type:ref.mime});
   const uploaded=await fetcher(assetURL(u.upload_url,need),{method:'PUT',headers:u.upload_headers||{'Content-Type':ref.mime},body:Buffer.from(ref.data,'base64'),redirect:'error',signal:AbortSignal.timeout(60000)});
   need(uploaded.ok,'Higgsfield reference upload failed',502);
   const publicURL=assetURL(u.public_url,need);r=await call('/'+modelIds[p],{prompt:d.prompt,image_url:publicURL,duration:d.seconds,resolution:'720p',generate_audio:true});id=r.request_id;
  }
  need(jobId(id),'Provider returned no job ID',502);return {id,status:'RUNNING'};
 }
 if(d.action==='poll'||d.action==='download'){
  need(jobId(d.id),'Invalid job ID');let r,status,url;
  if(p==='grok'){r=await call('/videos/'+encodeURIComponent(d.id));status=r.status;url=r.video?.url}
  if(p==='heygen'){r=await call('/v3/models/videos/'+encodeURIComponent(d.id));r=r.data||r;status=r.status;url=r.video_url}
  if(p==='higgsfield'){r=await call('/requests/'+encodeURIComponent(d.id)+'/status');status=r.status;url=r.video?.url||r.result?.video?.url}
  if(p==='kling'){r=await call('/tasks?task_ids='+encodeURIComponent(d.id));need(r.code===undefined||r.code===0,'Kling query failed',502);const t=Array.isArray(r.data)?r.data[0]:r.data?.tasks?.[0]||r.data;status=t?.status||t?.task_status;url=t?.task_result?.videos?.[0]?.url||t?.result?.videos?.[0]?.url||t?.output?.videos?.[0]?.url}
  status=String(status||'').toLowerCase();need(status,'Missing provider job status',502);
  need(!['failed','error','canceled','cancelled','expired','nsfw','rejected'].includes(status),'Video generation ended: '+status,409);
  if(!['done','completed','succeeded','success','succeed'].includes(status))return {status:'RUNNING'};
  need(url,'Completed job has no video URL',502);if(d.action==='poll')return {status:'COMPLETED'};
  const b=await mediaBytes(fetcher,url,need),offset=d.offset;need(Number.isSafeInteger(offset)&&offset>=0&&offset<b.length,'Invalid download offset');const end=Math.min(offset+2*1024*1024,b.length);
  return {status:'COMPLETED',data:b.subarray(offset,end).toString('base64'),next:end,total:b.length,mime:'video/mp4'};
 }
 need(false,'Unsupported media action');
}
