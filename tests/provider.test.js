import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dispatch,classify} from '../api/provider.js';
const key='test-secret-not-real';
function mock(queue,calls=[]){return async(url,opts)=>{calls.push({url,opts,body:opts.body?JSON.parse(opts.body):undefined});assert(queue.length,'unexpected request');const next=queue.shift();return new Response(JSON.stringify(next.body||next),{status:typeof next.status==='number'?next.status:200,headers:{'Content-Type':'application/json'}})}}
test('catalog uses supplied key and separates supported from unavailable models',async()=>{
 const calls=[];const r=await dispatch({provider:'gemini',action:'catalog'},key,mock([{models:[{name:'models/gemini-3.1-flash-image'},{name:'models/gemini-omni-1.2-flash'},{name:'models/veo-3.1'}],nextPageToken:'page'},{models:[{name:'models/gemini-3.1-flash',supportedGenerationMethods:['generateContent']}]}],calls));
 assert.deepEqual(r.models.map(x=>[x.type,x.adapter]),[['image',true],['video',true],['video',false],['text',true]]);
 assert.equal(calls[0].opts.headers['x-goog-api-key'],key);assert.ok(calls[1].url.includes('pageToken=page'));assert.ok(!JSON.stringify(r).includes(key));
});
test('OpenAI and Claude text use the selected account and actual model',async()=>{
 for(const provider of ['openai','claude']){
  const calls=[],model=provider==='openai'?'gpt-test':'claude-test';
  const response=provider==='openai'?{output:[{type:'message',content:[{type:'output_text',text:'real output'}]}]}:{content:[{type:'text',text:'real output'}]};
  const r=await dispatch({provider,action:'text',model,prompt:'Generate strategy',system:'Return JSON'},key,mock([response],calls));
  assert.equal(r.text,'real output');assert.equal(calls[0].body.model,model);assert.equal(calls[0].opts.headers[provider==='openai'?'Authorization':'x-api-key'],provider==='openai'?'Bearer '+key:key);
 }
});
test('Gemini image and video calls include reference and exact planned duration',async()=>{
 const calls=[];const image=await dispatch({provider:'gemini',action:'image',model:'gemini-3.1-flash-image',prompt:'Opening frame'},key,mock([{candidates:[{content:{parts:[{inlineData:{data:'AAAA',mimeType:'image/png'}}]}}]}],calls));
 assert.equal(image.data,'AAAA');assert.equal(calls[0].body.generationConfig.imageConfig.aspectRatio,'9:16');
 const job=await dispatch({provider:'gemini',action:'video',model:'gemini-omni-1.2-flash',prompt:'Continue the scene',reference:'data:image/png;base64,AAAA',seconds:7},key,mock([{id:'v1_job',status:'in_progress'}],calls));
 assert.equal(job.id,'v1_job');assert.equal(calls[1].body.response_format.duration,'7s');assert.equal(calls[1].body.background,true);assert.equal(calls[1].body.input[0].data,'AAAA');
});
test('video retrieval is bounded and does not depend on server process memory',async()=>{
 const data=Buffer.alloc(3*1024*1024,123).toString('base64');const result={status:'completed',steps:[{type:'model_output',content:[{type:'video',data}]}]};
 const poll=await dispatch({provider:'gemini',action:'poll',id:'v1_job'},key,mock([result]));assert.equal(poll.size,3*1024*1024);
 const first=await dispatch({provider:'gemini',action:'download',id:'v1_job',offset:0},key,mock([result]));assert.equal(Buffer.from(first.data,'base64').length,2*1024*1024);
 const last=await dispatch({provider:'gemini',action:'download',id:'v1_job',offset:first.next},key,mock([result]));assert.equal(last.next,last.total);
});
test('invalid keys and unsupported models fail, errors redact the supplied key',async()=>{
 await assert.rejects(dispatch({provider:'openai',action:'catalog'},key,mock([{status:401,body:{error:{message:'bad '+key}}}])),e=>e.status===401&&!e.message.includes(key));
 await assert.rejects(dispatch({provider:'gemini',action:'video',model:'veo-unknown',prompt:'test'},key,mock([])),/Unsupported video model/);
 await assert.rejects(dispatch({provider:'evil',action:'catalog'},key,mock([])),/Unknown provider/);
});


test('archived demos have a 20-second target and explicit reported model assignments without changing source runtimes',async()=>{
 const {readFile}=await import('node:fs/promises');
 const entries=JSON.parse(await readFile(new URL('../examples/demo-manifest.json',import.meta.url),'utf8'));
 assert.equal(entries.length,2);
 for(const e of entries){
  assert.equal(e.targetDuration,20);assert.ok(Math.abs(e.duration-20)<1);
  assert.equal(e.demoModel.image,'Nano Banana 2.1');assert.equal(e.demoModel.video,'Omni 1.2');assert.equal(e.demoModel.platform,'Google Flow');
  for(const id of ['audience','strategy','director','media','audio'])assert.equal(e.demoModel.agents[id],'OpenAI 6.0 Sol');
  for(const id of ['qa','manager'])assert.equal(e.demoModel.agents[id],'Gemini 3.1 Pro with Vision');
  assert.match(e.demoModel.provenance,/not independently verified/);
  assert.ok(Math.abs(e.clips.reduce((sum,c)=>sum+c.duration,0)-e.duration)<.001);
 }
});


test('OpenRouter and Grok use authenticated chat completions and preserve vision inputs',async()=>{for(const [provider,model] of [['openrouter','google/gemini-3.1-pro'],['grok','grok-4.7']]){const calls=[];const r=await dispatch({provider,action:'text',model,prompt:'New brand brief',system:'Return JSON',files:[{uri:'data:image/jpeg;base64,AAAA'}]},key,mock([{choices:[{message:{content:'{}'}}]}],calls));assert.equal(r.text,'{}');assert.match(calls[0].url,/chat\/completions$/);assert.equal(calls[0].body.messages[1].content[1].type,'image_url')}});
test('Grok image and video requests use real model identifiers and preserve the first frame',async()=>{const calls=[];const image=await dispatch({provider:'grok',action:'image',model:'grok-imagine-image-2.0',prompt:'Product still'},key,mock([{data:[{b64_json:'AAAA'}]}],calls));assert.equal(image.data,'AAAA');const r=await dispatch({provider:'grok',action:'video',model:'grok-imagine-video-1.5',prompt:'Action',reference:'data:image/jpeg;base64,AAAA',seconds:5},key,mock([{request_id:'test1'}],calls));assert.equal(r.id,'test1');assert.equal(calls[1].body.image.url,'data:image/jpeg;base64,AAAA')});
test('HeyGen and Kling submit reference-led native-audio shots and retain provider IDs',async()=>{for(const [provider,model,response] of [['heygen','heygen-video-1',{video_id:'test1'}],['kling','kling-3.0',{code:0,data:{task_id:'test1'}}]]){const calls=[];const r=await dispatch({provider,action:'video',model,prompt:'Action',reference:'data:image/jpeg;base64,AAAA',seconds:5},key,mock([response],calls));assert.equal(r.id,'test1');assert.equal(provider==='heygen'?calls[0].body.image.data:calls[0].body.contents[1].url,'AAAA')}});


test('Higgsfield uploads the reference without forwarding its API key and returns an asynchronous ID',async()=>{const calls=[];const fetcher=async(url,opts)=>{calls.push({url,opts});if(url.endsWith('/generate-upload-url'))return Response.json({upload_url:'https://storage.googleapis.com/test/signed',public_url:'https://storage.googleapis.com/test/reference.jpg',upload_headers:{'Content-Type':'image/jpeg'}});if(opts.method==='PUT')return new Response('',{status:200});return Response.json({request_id:'hf_123'})};const result=await dispatch({provider:'higgsfield',action:'video',model:'bytedance/seedance-2.0/image-to-video',prompt:'Action',reference:'data:image/jpeg;base64,AAAA',seconds:5},key,fetcher);assert.equal(result.id,'hf_123');assert.equal(calls[0].opts.headers.Authorization,'Key '+key);assert.equal(calls[1].opts.headers.Authorization,undefined);assert.equal(JSON.parse(calls[2].opts.body).generate_audio,true)});
test('external video polling preserves terminal failure and rejects untrusted asset hosts',async()=>{await assert.rejects(dispatch({provider:'grok',action:'poll',id:'g1'},key,mock([{status:'failed'}])),/Video generation ended/);await assert.rejects(dispatch({provider:'heygen',action:'download',id:'h1',offset:0},key,mock([{status:'completed',video_url:'http://127.0.0.1/a.mp4'}])),/Unsupported provider asset host/);assert.equal((await dispatch({provider:'grok',action:'poll',id:'g1'},key,mock([{status:'done',video:{url:'https://vidgen.x.ai/test.mp4'}}]))).status,'COMPLETED')});
