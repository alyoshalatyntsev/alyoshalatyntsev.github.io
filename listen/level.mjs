// Analyser only. Neither the captured track nor the incoming audio is played here.
export class Level {
  constructor(canvas){
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d');
    this.bars=new Float32Array(80);
    this.paint();
  }
  enable(){
    try{
      this.audio??=new AudioContext();
      if(this.audio.state!=='running')this.audio.resume().catch(()=>{});
      this.idle();
    }catch{}
  }
  idle(){
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>{
      if(!this.input && this.audio?.state==='running')this.audio.suspend().catch(()=>{});
    },10000);
  }
  watch(track,onSilence){
    cancelAnimationFrame(this.frame);
    this.input?.disconnect();
    this.input=null;
    this.bars.fill(0);
    this.paint();
    onSilence(false);
    if(!track){this.idle();return;}
    this.enable();
    if(!this.audio)return;
    const analyser=this.audio.createAnalyser();
    analyser.fftSize=1024;
    this.input=this.audio.createMediaStreamSource(new MediaStream([track]));
    this.input.connect(analyser);
    const samples=new Float32Array(analyser.fftSize);
    let last=0,quietSince=0,silent=false;
    const draw=at=>{
      if(at-last>58){
        last=at;
        analyser.getFloatTimeDomainData(samples);
        let energy=0;
        for(const v of samples)energy+=v*v;
        const quiet=track.enabled && energy/samples.length<1e-10 && this.audio.state==='running';
        quietSince=quiet?(quietSince||at):0;
        const next=quiet && at-quietSince>7000;
        if(next!==silent){silent=next;onSilence(silent);}
        this.bars.copyWithin(0,1);
        this.bars[this.bars.length-1]=Math.min(1,Math.sqrt(Math.sqrt(energy/samples.length)*3));
        this.paint();
      }
      this.frame=requestAnimationFrame(draw);
    };
    this.frame=requestAnimationFrame(draw);
  }
  paint(){
    const ctx=this.ctx,{width,height}=this.canvas;
    const step=width/this.bars.length;
    ctx.clearRect(0,0,width,height);
    ctx.lineWidth=step*.56;
    ctx.lineCap='round';
    this.bars.forEach((level,i)=>{
      const x=(i+.5)*step,h=Math.max(.05,level*(height-step)/2);
      ctx.strokeStyle=level>.01?'#21643c':'#cfd8ca';
      ctx.beginPath();ctx.moveTo(x,height/2-h);ctx.lineTo(x,height/2+h);ctx.stroke();
    });
  }
}
