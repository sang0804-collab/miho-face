/* A23_VIDEO_V1: same trusted Tailnet origin as the photo panel. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('mihoVideo'), open = $('mihoVideoOpen'), form = $('mihoVideoForm');
  const status = $('mihoVideoStatus'), generate = $('mihoVideoRun'), result = $('mihoVideoResult');
  const positive = $('mihoVideoPositive'), negative = $('mihoVideoNegative'), sound = $('mihoVideoSound');
  const duration = $('mihoVideoLength');
  const presets = {
    long:{frames:81,fps:8,prefix:'miho_a23_wan21_long',sound:'miho_video_soft_loop_10s.wav',pattern:/^miho_a23_wan21_long_[0-9]+_?\.mp4$/i},
    short:{frames:33,fps:16,prefix:'miho_a23_wan21',sound:'miho_video_soft_loop.wav',pattern:/^miho_a23_wan21_[0-9]+_?\.mp4$/i}
  };
  const key = 'miho-face:photo-serve-v1';
  const PHOTO_ADDRESS = '사진 만들기에서 Tailscale Serve 주소를 먼저 저장해 줘.';
  const busyText = 'PC가 사진이나 대화를 처리 중이야. 끝난 뒤 다시 눌러 줘.';
  let busy = false;
  function endpoint(){
    try {
      const url=new URL(localStorage.getItem(key)||'');
      if(url.protocol==='https:'&&/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(url.hostname)&&!url.username&&!url.password&&!url.port&&url.pathname==='/'&&!url.hash&&!url.search)return url.origin;
    }catch(_){}
    throw new Error(PHOTO_ADDRESS);
  }
  function build(plus,minus,withAudio,seed,preset){
    const g={
      '1':{class_type:'UNETLoader',inputs:{unet_name:'wan2.1_t2v_1.3B_fp16.safetensors',weight_dtype:'default'}},
      '2':{class_type:'CLIPLoader',inputs:{clip_name:'umt5_xxl_fp8_e4m3fn_scaled.safetensors',type:'wan',device:'default'}},
      '3':{class_type:'VAELoader',inputs:{vae_name:'wan_2.1_vae.safetensors'}},
      '4':{class_type:'CLIPTextEncode',inputs:{clip:['2',0],text:plus}},
      '5':{class_type:'CLIPTextEncode',inputs:{clip:['2',0],text:minus}},
      '6':{class_type:'EmptyHunyuanLatentVideo',inputs:{width:320,height:576,length:preset.frames,batch_size:1}},
      '7':{class_type:'ModelSamplingSD3',inputs:{model:['1',0],shift:8}},
      '8':{class_type:'KSampler',inputs:{model:['7',0],positive:['4',0],negative:['5',0],latent_image:['6',0],seed,steps:16,cfg:6,sampler_name:'uni_pc',scheduler:'simple',denoise:1}},
      '9':{class_type:'VAEDecodeTiled',inputs:{samples:['8',0],vae:['3',0],tile_size:256,overlap:64,temporal_size:16,temporal_overlap:4}},
      '11':{class_type:'CreateVideo',inputs:{images:['9',0],fps:preset.fps}},
      '12':{class_type:'SaveVideo',inputs:{video:['11',0],filename_prefix:'video/'+preset.prefix,format:'auto','format.codec':'auto'}},
    };
    if(withAudio){
      g['10']={class_type:'LoadAudio',inputs:{audio:preset.sound}};
      g['11'].inputs.audio=['10',0];
    }
    return g;
  }
  async function request(base,path,options={}){
    const response=await fetch(base+path,{mode:'cors',credentials:'omit',cache:'no-store',
      redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15_000),...options});
    if(!response.ok){
      if(response.status===409||response.status===429)throw new Error(busyText);
      const detail=await response.json().catch(()=>null);
      if(detail?.error?.type==='prompt_outputs_failed_validation'||detail?.node_errors&&Object.keys(detail.node_errors).length)
        throw new Error('PC에 이 영상 프리셋의 모델이나 음원이 준비됐는지 확인해 줘.');
      throw new Error('PC 영상 응답 오류 ('+response.status+')');
    }
    return response.json();
  }
  function videoPath(job,base,preset){
    const out=job?.outputs?.['12'];
    if(!out)return null;
    // Comfy represents VIDEO as images/gifs or videos depending on its version.
    const rows=[out.videos,out.images,out.gifs].flatMap(q=>Array.isArray(q)?q:[]);
    const valid=rows.find(x=>x&&x.type==='output'&&x.subfolder==='video'&&
      typeof x.filename==='string'&&preset.pattern.test(x.filename));
    if(!valid)return null;
    return base+'/view?'+new URLSearchParams({filename:valid.filename,subfolder:'video',type:'output'});
  }
  async function poll(base,id,preset){
    const limit=Date.now()+30*60_000;
    while(Date.now()<limit){
      await new Promise(r=>setTimeout(r,2000));
      let h;
      try{h=await request(base,'/history/'+encodeURIComponent(id));}
      catch(e){
        if(e instanceof TypeError||e.name==='TimeoutError'||e.name==='AbortError'){
          status.textContent='PC 연결을 다시 확인 중이야. 중복 요청은 보내지 않았어.';
          continue;
        }
        throw e;
      }
      const job=h?.[id];
      if(job?.status?.status_str==='error'||job?.status?.messages?.some(m=>Array.isArray(m)&&['execution_error','execution_interrupted'].includes(m[0])))
        throw new Error('PC에서 영상 생성이 중단됐어.');
      const path=videoPath(job,base,preset);
      if(path)return path;
      if(job?.status?.completed)throw new Error('작업은 끝났지만 MP4 결과를 찾지 못했어.');
      status.textContent='PC에서 영상을 만드는 중이야. 이 창을 닫아도 요청은 유지돼.';
    }
    throw new Error('영상 상태 확인 시간이 끝났어. 다시 만들기 전에 PC 작업 목록을 확인해 줘.');
  }
  open.addEventListener('click',()=>{
    if(!dialog.open){
      dialog.showModal();
      if(!busy&&result.hidden){status.textContent='';try{endpoint();}catch(e){status.textContent=e.message;}}
    }
  });
  $('mihoVideoClose').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('pointerdown',e=>e.stopPropagation());
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(busy)return;
    if(document.documentElement.dataset.mihoChatPending==='yes'){status.textContent=busyText;return;}
    const plus=positive.value,minus=negative.value,withAudio=sound.value==='soundtrack';
    const preset=duration.value==='short'?presets.short:presets.long;
    if(!plus.trim()){
      status.textContent='긍정 프롬프트를 적어 줘.';
      positive.focus();return;
    }
    let base;
    try{base=endpoint();}catch(err){status.textContent=err.message;return;}
    let submitted=false;
    busy=true;generate.disabled=true;
    const previous=result.getAttribute('src');
    if(!result.hidden)result.pause();
    result.hidden=true;
    status.textContent='PC에 영상 요청을 보내는 중이야.';
    try{
      const seed=crypto.getRandomValues(new Uint32Array(1))[0];
      submitted=true;
      const accepted=await request(base,'/prompt',{method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({prompt:build(plus,minus,withAudio,seed,preset),client_id:crypto.randomUUID()})});
      if(typeof accepted.prompt_id!=='string'||!/^[a-f0-9-]{36}$/i.test(accepted.prompt_id))
        throw new Error('PC 작업 번호를 확인하지 못했어. 다시 보내기 전에 PC를 확인해 줘.');
      status.textContent='PC가 영상 요청을 받았어. 생성하는 중이야.';
      const video=await poll(base,accepted.prompt_id,preset);
      result.src=video;
      result.hidden=false;
      status.textContent='영상이 준비됐어. 재생 버튼을 눌러 봐.';
    }catch(err){
      if(previous)result.hidden=false;
      status.textContent=err instanceof TypeError||err.name==='TimeoutError'||err.name==='AbortError'?
        (submitted?'요청 수락 여부를 확인하지 못했어. Tailscale을 켜고 브라우저에서 로컬 네트워크 접근을 허용해 줘. 다시 보내기 전엔 PC 작업 목록을 확인해 줘.':'PC에 접속하지 못했어. Tailscale을 켜고 브라우저에서 로컬 네트워크 접근을 허용해 줘.'):err.message;
    }finally{
      busy=false;generate.disabled=false;
    }
  });
  result.addEventListener('error',()=>{
    if(!result.hidden)status.textContent='영상 파일을 재생하지 못했어. Tailscale 연결과 MP4 지원을 확인해 줘.';
  });
})();