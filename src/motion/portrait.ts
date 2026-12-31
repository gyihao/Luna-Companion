// SPDX-License-Identifier: MPL-2.0
import type {Pose} from './behavior';
import {bodyZone,type Zone} from './touch-zones';
import type {ExpressionPatches} from './expressions';
import {Face,PATCH} from './face';
import {drawFlatStretch,flatLift} from './flat-stretch';
import {listeningSeat, wearingPlate, musicHeadHeight, type MusicArt, type MusicPlate} from './music-art';
import {compileProgram,createGlContext,createHalfCanvas,uploadTexture} from './webgl';

/** A replaceable upper pose in the original artwork's coordinates. */
export interface PortraitLayer {
  readonly area: {x:number;y:number;w:number;h:number};
  readonly faceOffset?: readonly [number,number];
  readonly canvas: HTMLCanvasElement;
  readonly visible: boolean;
  readonly balance?: boolean;
  setHead?(head?:MusicPlate):void;
  /** A pen stroke or a temporary change of sleeves updates only this region. */
  readonly patch?: {x:number;y:number;canvas:HTMLCanvasElement};
  preparePat?(arm:HTMLImageElement,x:number,y:number): HTMLCanvasElement | undefined;
  prepareRaise?(): Promise<void>;
  readonly raiseReady?: boolean;
  prepareClose?(): Promise<void>;
  readonly closeReady?: boolean;
  raisedAt?(x:number,y:number): boolean;
  paint(p:Pose,patArm?:boolean,stroke?:number): boolean;
  frontAt?(x:number,y:number): boolean;
  alphaAt(x:number,y:number): number | undefined;
}
interface LowerPlate {
  readonly image:HTMLImageElement|HTMLCanvasElement;
  readonly compact?:HTMLCanvasElement;
  readonly alpha:Uint8Array;
}
export interface StandingLayer extends LowerPlate {
  readonly width:number;
  readonly height:number;
  readonly cutY:number;
  readonly feather:number;
  /** Vertical placement of the live upper drawing. Omitted on the standing extension. */
  readonly drop?:number;
  readonly book?:LowerPlate;
  readonly back?:{
    readonly image:HTMLImageElement;
    readonly alpha:Uint8Array;
    readonly compact:HTMLCanvasElement;
    readonly x:number;
    readonly y:number;
    readonly width:number;
    readonly height:number;
  };
}

export const W=1086, H=1448;
export type UpperMotion = { weight:number; roll:number; pivot:number };
const center=[0,0] as const;
export type {Zone} from './touch-zones';
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const ramp=(a:number,b:number,n:number)=>{n=clamp((n-a)/(b-a),0,1);return n*n*(3-2*n);};
const cols=91, rows=127, size=(cols+1)*(rows+1);
const stride=8;

// Bind the neck, shoulder line, torso and the two sets of long locks separately.
// Weights are in the rest frame, independent of viewport scale. The head is
// a rigid joint all the way through the jaw. The skirt hem stays anchored.
function bind(x:number,y:number,arr:Float32Array,idx=0){
  const center=561-45*ramp(280,900,y);
  const u=x-center, d=Math.abs(u);
  const outer=(u<0?200:199)+.37*Math.max(0,y-410);
  const inner=(u<0?174:161)+50*ramp(420,565,y)-80*ramp(585,845,y)+190*ramp(850,1175,y);
  const lock=ramp(outer-29,outer+32,d);
  const back=ramp(inner-6,inner+57,d);
  const hair=ramp(260,465,y)*Math.max(lock,back)*(1-ramp(1090,1210,y)*(1-lock));
  const head=1-ramp(378,473,y);
  const down=ramp(268,1127,y);
  const rot=head*(1-hair)+(1-ramp(314,710,y))*hair;
  const torso=(1-head)*(1-hair)*(1-ramp(490,895,y));
  arr[idx]=x;arr[idx+1]=y;arr[idx+2]=rot;arr[idx+3]=torso;
  arr[idx+4]=hair*(1-down)*(.9+.1*lock);
  arr[idx+5]=hair*down*(.53+.47*lock);
  arr[idx+6]=u<0?-1:1;
  arr[idx+7]=lock;
}

class Spring {
  x=0;v=0;
  move(target:number,hz:number,drag:number,dt:number){
    const w=hz*2*Math.PI;
    this.v+=((target-this.x)*w*w-this.v*2*drag*w)*dt;
    this.x+=this.v*dt;
  }
  clear(){this.x=this.v=0}
}

class Rig {
  rest=new Float32Array(stride*size);
  uv=new Float32Array(size*2);
  xy=new Float32Array(size*2);
  tri=new Uint16Array(cols*rows*6);
  private mid=new Spring();private end=new Spring();private bow=new Spring();
  private speed=0;
  private tx=0;private ty=0;private sn=0;private cs=0;private breath=0;
  private weight=0;private settle=0;
  constructor(){
    for(let j=0,k=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const index=i+j*(cols+1), u=i/cols,v=j/rows;
      this.uv[index*2]=u;this.uv[index*2+1]=v;
      bind(u*W,v*H,this.rest,index*stride);
      if(i<cols&&j<rows){
        const a=index,b=a+cols+1;
        this.tri.set([a,a+1,b,b,a+1,b+1],k);k+=6;
      }
    }
  }
  clear(){ this.mid.clear();this.end.clear();this.bow.clear();this.speed=0; }
  tug(dx:number){ this.speed=clamp(this.speed-dx*.95,-46,46); }
  step(p:Pose,dt:number,weight=0,settle=0,join?:number,wearing=false){
    this.weight=weight;this.settle=settle;
    const angle=p.tilt*.046;
    this.sn=Math.sin(angle);this.cs=Math.cos(angle)-1;
    this.tx=p.tilt*2.2+p.gazeX*1.7;
    this.ty=p.nod*7.6-p.breath*1.35;
    // Both cat ears sit 165px from the centre, well outside the old crown.
    // Absorb upward overshoot only at the top, leaving the face rigid.
    const guard=wearing?Math.max(0,174*Math.abs(this.sn+weight)-this.ty-settle-6):0;
    this.breath=p.breath;
    const n=Math.ceil(dt*150); // short semi-implicit steps keep the chains stable
    for(let i=0;i<n;i++) {
      const h=dt/n;
      this.speed*=Math.exp(-6*h);
      this.mid.move(this.speed*.52-p.tilt*4-this.weight*185,2.2,.71,h);
      this.end.move(this.mid.x*1.32+this.speed*.44,1.6,.56,h);
      this.bow.move(this.end.x*.2-p.tilt*1.4-p.breath*.8,2,.73,h);
    }
    for(let k=0;k<size;k++) {
      const i=k*stride, j=k*2;
      this.place(this.rest,i,this.xy,j);
      if(guard && this.rest[i+1]<166)this.xy[j+1]+=guard*(1-ramp(18,166,this.rest[i+1]));
      if(join && this.rest[i+1]>join-130) {
        // Pin the waist and the cuffs to the chair. Stop all displacement a
        // grid row above the join so real pen motion never tears the sleeve.
        const pin=ramp(join-130,join-16,this.rest[i+1]);
        this.xy[j]+=(this.rest[i]-this.xy[j])*pin;
        this.xy[j+1]+=(this.rest[i+1]-this.xy[j+1])*pin;
      }
    }
  }
  private place(a:Float32Array,i:number,out:Float32Array,q:number){
    const x=a[i],y=a[i+1],rot=a[i+2],torso=a[i+3],mid=a[i+4],end=a[i+5],side=a[i+6],lock=a[i+7];
    const dx=x-560,dy=y-390;
    const sx=this.tx+dx*this.cs-dy*this.sn,sy=this.ty+dy*this.cs+dx*this.sn;
    const tail=end*(this.end.x+side*this.bow.x*(1-.45*lock));
    out[q]=x+rot*sx+torso*(this.breath*dx*.004+this.tx*.3)+mid*this.mid.x+tail;
    out[q+1]=y+rot*sy+torso*(this.ty*.34-this.breath*1.65)+mid*(this.ty*.45+side*this.mid.x*.14)+end*(this.bow.x*.43-side*this.end.x*.095);
    if(this.weight || this.settle){
      // One small rotation about the lower body. Taper the very last part
      // before the knee strip, never pulling a planted shoe off its mark.
      const upper=1-ramp(1020,1370,y);
      out[q]+=(1370-y)*this.weight*upper;
      out[q+1]+=((x-543)*this.weight+this.settle)*upper;
    }
  }
  // Solve the inverse map on the same triangles as the renderer, including
  // hair translated away from a stationary cursor.
  local(px:number,py:number){
    let x=px,y=py;
    for(let k=0;k<4;k++){
      const fx=clamp(x*cols/W,0,cols-.00001), fy=clamp(y*rows/H,0,rows-.00001);
      const i=Math.floor(fx),j=Math.floor(fy),u=fx-i,v=fy-j;
      const a=(j*(cols+1)+i)*2,b=a+2*(cols+1);
      const ax=this.xy;
      const coord=(c:number)=> u+v<=1?
        (1-u-v)*ax[a+c]+u*ax[a+2+c]+v*ax[b+c]:
        (u+v-1)*ax[b+2+c]+(1-v)*ax[a+2+c]+(1-u)*ax[b+c];
      x+=px-coord(0);y+=py-coord(1);
    }
    return {x,y};
  }
}

// A 600 px presentation on a 1x display leaves fewer than 0.27 pixels per
// ink pixel. Integrate the static upper art once before the final downscale.
// Keep these cached levels separate from the original textures and hit masks.
function halfPlate(image:HTMLImageElement|HTMLCanvasElement){
  return createHalfCanvas(image,W,H);
}
interface FilteredPlates { original:HTMLCanvasElement|HTMLImageElement; source:HTMLCanvasElement; hands?:HTMLCanvasElement }

function makeProgram(gl:WebGLRenderingContext,layered:boolean){
  return compileProgram(gl,`
    attribute vec2 xy;
    attribute vec2 uv;
    varying vec2 st;
    void main(){
      st=uv;
      gl_Position=vec4(xy.x/543.0-1.0,1.0-xy.y/724.0,0.,1.);
    }`,`${layered?'#define LAYERED':''}
    precision highp float;
    varying vec2 st;
    uniform sampler2D source;
    uniform sampler2D features;
    uniform sampler2D strip;
    uniform bool standingPass;
    uniform bool minified;
    uniform vec2 stripRegion;
    #ifdef LAYERED
    uniform sampler2D hands;
    uniform bool holding;
    uniform vec4 area;
    #endif
    uniform vec4 bounds;
    void main(){
      if(standingPass){
        float row=st.y<stripRegion.y ? 1.+st.y : st.y;
        gl_FragColor=texture2D(strip,vec2(st.x,row*stripRegion.x));
        return;
      }
      vec4 color=texture2D(source,st);
      #ifdef LAYERED
      if(holding){
        vec2 body=(st*vec2(1086.,1448.)-area.xy)/area.zw;
        if(body.x>0.&&body.y>0.&&body.x<1.&&body.y<1.)color=texture2D(hands,body);
      }
      #endif
      vec2 q=(st*vec2(1086.,1448.)-bounds.xy)/bounds.zw;
      if(q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.){
        vec4 f;
        if(minified){
          vec2 d=vec2(.56)/bounds.zw;
          vec2 e=vec2(d.x,-d.y);
          f=.25*(texture2D(features,q+d)+texture2D(features,q-d)
                +texture2D(features,q+e)+texture2D(features,q-e));
        }else f=texture2D(features,q);
        color=f+color*(1.-f.a);
      }
      gl_FragColor=color;
    }`);
}

function gpu(gl:WebGLRenderingContext,source:HTMLImageElement,face:Face,rig:Rig,layer?:PortraitLayer) {
  const prog=makeProgram(gl,!!layer);
  const textures:WebGLTexture[]=[];
  const buffers:WebGLBuffer[]=[];
  const buffer=()=>{
    const b=gl.createBuffer()!;
    buffers.push(b);
    return b;
  };
  // Four extra, stationary corners after the deforming grid. They share the
  // original projection; only the viewport changes for the lower strip.
  const attr=(name:string,data:Float32Array,mode:number,w:number,h:number)=>{
    const corners=new Float32Array([0,0,0,h,w,0,w,h]);
    const b=buffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
    gl.bufferData(gl.ARRAY_BUFFER,data.byteLength+corners.byteLength,mode);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,data);
    gl.bufferSubData(gl.ARRAY_BUFFER,data.byteLength,corners);
    const a=gl.getAttribLocation(prog,name);
    gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
    return b;
  };
  attr('uv',rig.uv,gl.STATIC_DRAW,1,1);
  const vertices=attr('xy',rig.xy,gl.DYNAMIC_DRAW,W,H);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,rig.tri,gl.STATIC_DRAW);
  const bindLayer=(unit:number,name:string,img:HTMLCanvasElement|HTMLImageElement)=>{
    textures.push(uploadTexture(gl,unit,gl.getUniformLocation(prog,name),img));
  };
  bindLayer(0,'source',source);bindLayer(1,'features',face.canvas);
  if(layer){
    bindLayer(2,'hands',layer.canvas);
    const {x,y,w,h}=layer.area;
    gl.uniform4f(gl.getUniformLocation(prog,'area'),x,y,w,h);
  }
  const holding=gl.getUniformLocation(prog,'holding');
  const bounds=gl.getUniformLocation(prog,'bounds');
  const standingPass=gl.getUniformLocation(prog,'standingPass');
  const stripRegion=gl.getUniformLocation(prog,'stripRegion');
  const minified=gl.getUniformLocation(prog,'minified');
  const idleSampler=gl.getUniformLocation(prog,'source');
  const handSampler=gl.getUniformLocation(prog,'hands');
  const stripSampler=gl.getUniformLocation(prog,'strip');
  let current:HTMLCanvasElement|HTMLImageElement=source;
  let half:FilteredPlates|undefined;
  let halfPatch:CanvasRenderingContext2D|undefined;
  let strip:StandingLayer['image']|undefined;
  let backTex:HTMLImageElement|HTMLCanvasElement|undefined;
  function paint(dirty:boolean,layerDirty:boolean,standing:StandingLayer|undefined,filtered:FilteredPlates|undefined,
                 base:HTMLCanvasElement|HTMLImageElement,headDirty:boolean){
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    if(standing?.back){
      const b=standing.back;
      const bImg=filtered?b.compact:b.image;
      if(!backTex) textures.push(uploadTexture(gl,6,stripSampler,bImg));
      else if(backTex!==bImg){
        gl.activeTexture(gl.TEXTURE6);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bImg);
      }
      backTex=bImg;
      gl.disable(gl.BLEND);
      gl.viewport(b.x,gl.drawingBufferHeight-b.y-b.height,b.width,b.height);
      gl.uniform1i(stripSampler,6);
      gl.uniform2f(stripRegion,1,0);
      gl.uniform1i(standingPass,1);
      gl.drawArrays(gl.TRIANGLE_STRIP,size,4);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.viewport(0,gl.drawingBufferHeight-H-(standing?.drop??0),W,H);
    if(current!==base){
      gl.activeTexture(gl.TEXTURE0);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,base);
      current=base;
    }
    if(filtered && half!==filtered){
      if(!half){
        bindLayer(4,'source',filtered.source);
        if(filtered.hands)bindLayer(5,'hands',filtered.hands);
      }else{
        gl.activeTexture(gl.TEXTURE4);
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,filtered.source);
        if(filtered.hands){
          gl.activeTexture(gl.TEXTURE5);
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,filtered.hands);
        }
      }
      half=filtered;
    }
    if(half){
      gl.uniform1i(minified,filtered?1:0);
      gl.uniform1i(idleSampler,filtered?4:0);
      if(layer)gl.uniform1i(handSampler,filtered?.hands?5:2);
    }
    const [dx,dy]=layer?.visible&&layer.faceOffset||center;
    gl.uniform4f(bounds,PATCH.x+dx,PATCH.y+dy,PATCH.w,PATCH.h);
    gl.uniform1i(standingPass,0);
    if(dirty){gl.activeTexture(gl.TEXTURE1);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,face.canvas)}
    if(layer){
      gl.uniform1i(holding,layer.visible?1:0);
      if(layerDirty){
        const patch=headDirty?undefined:layer.patch;
        gl.activeTexture(gl.TEXTURE2);
        gl.texSubImage2D(gl.TEXTURE_2D,0,patch?.x??0,patch?.y??0,gl.RGBA,gl.UNSIGNED_BYTE,patch?.canvas??layer.canvas);
        if(patch && half){
          if(!halfPatch || halfPatch.canvas.width!==patch.canvas.width/2 ||
              halfPatch.canvas.height!==patch.canvas.height/2){
            const c=document.createElement('canvas');
            c.width=patch.canvas.width/2;c.height=patch.canvas.height/2;
            halfPatch=c.getContext('2d')!;
          }
          const {x,y,canvas}=patch;
          const target=halfPatch.canvas;
          halfPatch.clearRect(0,0,target.width,target.height);
          halfPatch.drawImage(canvas,0,0,target.width,target.height);
          gl.activeTexture(gl.TEXTURE5);
          gl.texSubImage2D(gl.TEXTURE_2D,0,x/2,y/2,gl.RGBA,gl.UNSIGNED_BYTE,target);
        }
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,rig.xy);
    gl.drawElements(gl.TRIANGLES,rig.tri.length,gl.UNSIGNED_SHORT,0);
    if(standing){
      if(standing.back) gl.disable(gl.BLEND);
      const bottom=layer?.visible && standing.book || standing;
      const image=filtered && bottom.compact || bottom.image;
      if(!strip) bindLayer(3,'strip',image);
      else if(strip!==image){
        gl.activeTexture(gl.TEXTURE3);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      }
      strip=image;
      // Blending stays disabled: transparent paint also replaces the old hem.
      const h=standing.height-standing.cutY;
      gl.viewport(0,0,W,h);
      gl.uniform1i(stripSampler,3);
      gl.uniform2f(stripRegion,h/(h+standing.feather),layer?.visible?standing.feather/h:0);
      gl.uniform1i(standingPass,1);
      gl.drawArrays(gl.TRIANGLE_STRIP,size,4);
    }
  }
  function dispose(){
    gl.useProgram(null);
    for(const t of textures)gl.deleteTexture(t);
    for(const b of buffers)gl.deleteBuffer(b);
    gl.deleteProgram(prog);
  }
  return {paint,dispose};
}

export class Portrait {
  private face:Face; private rig=new Rig();
  private paintGL?:ReturnType<typeof gpu>;
  private disposed=false;
  private readonly lifecycle=new AbortController();
  private flat?:CanvasRenderingContext2D;
  private stretch=0;
  private mask=new Uint8Array(W*H);
  private source:HTMLImageElement;
  private lidX=0;private lidY=0;
  private weight=0;
  private standing?:StandingLayer;
  private filtered?:FilteredPlates;
  private wearing?:MusicArt;
  private dressed?:HTMLCanvasElement;
  private touching=false;
  private cutOffset=0;
  private headDirty=false;
  constructor(private readonly canvas:HTMLCanvasElement,source:HTMLImageElement,software=false,private readonly layer?:PortraitLayer,patches?:ExpressionPatches){
    if(source.naturalWidth!==W||source.naturalHeight!==H)throw new Error('母版尺寸不匹配');
    this.source=source;
    canvas.width=W;canvas.height=H;
    this.face=new Face(source,patches);
    const buf=document.createElement('canvas');buf.width=W;buf.height=H;
    const ctx=buf.getContext('2d',{willReadFrequently:true})!;ctx.drawImage(source,0,0);
    const pixels=ctx.getImageData(0,0,W,H).data;
    for(let i=0;i<W*H;i++)this.mask[i]=pixels[i*4+3];
    buf.width=buf.height=1;
    const gl=!software&&createGlContext(canvas);
    if(gl){
      this.paintGL=gpu(gl,source,this.face,this.rig,layer);
      const {signal}=this.lifecycle;
      canvas.addEventListener('webglcontextlost',e=>{
        e.preventDefault();
        this.paintGL=undefined;
      },{signal});
      canvas.addEventListener('webglcontextrestored',()=>{
        this.paintGL=gpu(gl,source,this.face,this.rig,layer);
        this.render(false,false);
      },{signal});
      canvas.dataset.renderer='webgl';
    }else{
      this.flat=canvas.getContext('2d')!;
      canvas.dataset.renderer='canvas';
    }
  }
  setPatches(patches?:ExpressionPatches){this.face.setPatches(patches)}
  get music(){return this.wearing}
  setMusic(art?:MusicArt,touching=false,offsetY=0){
    if(this.disposed)return;
    this.cutOffset=offsetY;
    if(this.wearing!==art){
      this.wearing=art;
      this.dressed=art&&wearingPlate(this.source,art);
      this.layer?.setHead?.(art?.M01);
      this.headDirty=true;
    }
    this.touching=!!art && touching;
  }
  private get listening(){
    return this.touching && !this.layer?.visible && (!this.drop || !!this.wearing?.draw);
  }
  private get displayPlate(){
    const seat=this.standing;
    return seat?.drop && seat.book && this.listening ? listeningSeat(seat,this.wearing!.draw!) : seat;
  }
  get height(){return this.standing?.height??H;}
  get lowerPlate(){return this.standing;}
  get software(){return !!this.flat;}
  get faceOffset(){return this.layer?.visible&&this.layer.faceOffset||center;}
  get raiseReady(){return !!this.layer?.raiseReady}
  prepareRaise(){void this.layer?.prepareRaise?.()}
  get closeReady(){return !!this.layer?.closeReady}
  prepareClose(){
    if(!this.layer?.prepareClose)return false
    void this.layer.prepareClose()
    return true
  }
  get drop(){return this.standing?.drop??0;}
  // The software renderer's shear must go to zero at the seated waist
  // (831 in upper-body coordinates), not at the bottom of the 388px drop.
  private get pivot(){return this.flat ? (this.standing?.cutY??1400)-this.drop : 1370}
  get upperMotion():UpperMotion {
    return {weight:this.weight,roll:this.flat?0:this.weight,pivot:this.pivot}
  }
  preparePat(arm:HTMLImageElement,x:number,y:number){return this.layer?.preparePat?.(arm,x,y)}
  setStanding(next?:StandingLayer){
    if(this.disposed||this.standing===next)return;
    this.standing=next;
    if(this.canvas.height!==this.height)this.canvas.height=this.height;
    // Resizing clears the drawing buffer. Restore the exact current frame
    // without advancing any spring, blink, gaze or active task.
    this.render(false,false);
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    this.lifecycle.abort();
    this.paintGL?.dispose();
    this.paintGL=undefined;
    this.flat=undefined;
    this.canvas.width=this.canvas.height=1;
  }
  draw(p:Pose,dt:number,reference=false,patArm=false,stroke=0){
    if(this.disposed)return;
    const lean=this.layer?.balance ? p.writing?.lean??0 : 0;
    this.weight=this.layer?.balance ? (this.drop ? .0026 : .0078)*(p.balance??0)-.0046*lean : 0;
    if(this.drop&&this.flat)this.weight=this.layer?.balance ? .0045*(p.balance??0) : 0;
    this.rig.step(p,dt,this.weight,lean*5.5+this.cutOffset,
      this.drop ? this.standing!.cutY-this.drop : undefined,!!this.wearing);
    // Lids settle a little after the gaze. A paused redraw must not advance
    // the simulation; one-off comparison poses use the given aim directly.
    if(dt>0){
      const follow=1-Math.exp(-dt/.043);
      this.lidX+=(p.gazeX-this.lidX)*follow;
      this.lidY+=(p.gazeY-this.lidY)*follow;
    }
    const dirty=reference?this.face.paint(p):this.face.paint(p,this.lidX,this.lidY);
    const layerDirty=this.layer?.paint(p,patArm,stroke)??false;
    if(this.flat)this.stretch=this.layer?.visible||p.holding ? 0 : p.stretch??0;
    this.render(dirty,layerDirty);
  }
  private render(dirty:boolean,layerDirty:boolean){
    const base=this.listening?this.wearing!.M02.image:this.dressed??this.source;
    const standing=this.displayPlate;
    if(this.headDirty){
      this.filtered=undefined;
      layerDirty=true;
    }
    if(layerDirty && this.layer?.patch && this.filtered?.hands){
      // Keep the cached low-DPI canvas valid through a renderer reset or
      // a later crop switch, even when the stroke began in close-up.
      const {x,y,canvas}=this.layer.patch, c=this.filtered.hands.getContext('2d')!;
      c.clearRect(x/2,y/2,canvas.width/2,canvas.height/2);
      c.drawImage(canvas,x/2,y/2,canvas.width/2,canvas.height/2);
    }
    const ratio=this.standing
      ? this.canvas.getBoundingClientRect().height*window.devicePixelRatio/this.height : 0;
    let filtered:FilteredPlates|undefined;
    if(ratio>0&&ratio<.47){
      if(this.filtered?.original!==base)this.filtered={
        original:base,source:halfPlate(base),
        hands:this.filtered?.hands??(this.layer&&halfPlate(this.layer.canvas)),
      };
      filtered=this.filtered;
    }
    if(this.paintGL)this.paintGL.paint(dirty,layerDirty,standing,filtered,base,this.headDirty);
    else if(this.flat){
      // The flat face follows the same rigid head lift as the illustration.
      const c=this.flat;
      c.clearRect(0,0,W,this.height);
      if(standing?.back){
        const b=standing.back;
        c.drawImage(filtered?b.compact:b.image,b.x,b.y,b.width,b.height);
      }
      c.save();
      if(this.drop)c.translate(0,this.drop);
      if(this.weight)c.transform(1,0,-this.weight,1,this.pivot*this.weight,0);
      if(this.cutOffset){
        const offset=Math.max(-6,this.cutOffset);
        c.transform(1,0,0,1-offset/this.pivot,0,offset);
      }
      if(this.stretch)drawFlatStretch(c,filtered?.source??base,W,H,this.stretch);
      else if(filtered)c.drawImage(filtered.source,0,0,W,H);
      else c.drawImage(base,0,0);
      if(this.layer?.visible){
        const {x,y,w,h}=this.layer.area;
        c.clearRect(x,y,w,h);
        if(filtered?.hands)c.drawImage(filtered.hands,x,y,w,h);
        else c.drawImage(this.layer.canvas,x,y);
      }
      const [dx,dy]=this.faceOffset;
      c.drawImage(this.face.canvas,PATCH.x+dx,PATCH.y+dy-flatLift(PATCH.y,this.stretch),PATCH.w,PATCH.h);
      c.restore();
      if(standing){
        const {cutY,height,feather}=standing;
        const {image,compact}=this.layer?.visible && standing.book || standing;
        const h=height-cutY,band=this.layer?.visible?feather:0;
        c.clearRect(0,cutY,W,h);
        // Match the upper body's prefilter at desktop scale. Direct CSS
        // minification aliases the diagonal outlines on the lap and cuffs.
        if(filtered && compact && !feather)c.drawImage(compact,0,cutY,W,h);
        else {
          if(band)c.drawImage(image,0,h,W,band,0,cutY,W,band);
          c.drawImage(image,0,band,W,h-band,0,cutY+band,W,h-band);
        }
      }
    }
    this.headDirty=false;
  }
  tug(dx:number){this.rig.tug(dx)}
  reset(){this.rig.clear();this.lidX=0;this.lidY=0;this.stretch=0}
  hit(px:number,py:number):{zone:Zone;side:number}{
    const arms=this.layer?.visible?'held':this.listening?'listening':'rest';
    // The foreground is drawn after the upper and lower plates. Invert its
    // rigid torso transform before consulting the forearm's own hit mask.
    if(!this.disposed&&this.layer?.frontAt){
      const {weight:w,roll:r,pivot}=this.upperMotion;
      const x=px-pivot*w,y=py-this.drop+543*r,d=1+w*r;
      if(this.layer.frontAt((x+w*y)/d,(y-r*x)/d))return {zone:'hand',side:px<559?-1:1};
    }
    if(this.standing&&py>=this.standing.cutY){
      const {height,cutY}=this.standing;
      const {alpha}=this.layer?.visible && this.standing.book || this.displayPlate!;
      const inside=!this.disposed&&px>=0&&px<W&&py<height&&
        alpha[(Math.floor(py)-cutY)*W+Math.floor(px)]>=48;
      return {zone:inside?bodyZone(px,py,this.drop,arms):'empty',side:px<559?-1:1};
    }
    const rawY=py;
    const hitBack=()=>{
      const b=this.standing?.back;
      if(this.disposed||!b)return false;
      const bx=Math.floor(px-b.x),by=Math.floor(rawY-b.y);
      return bx>=0&&bx<b.width&&by>=0&&by<b.height&&b.alpha[by*b.width+bx]>=48;
    };
    py-=this.drop;
    if(this.drop && py<0)return {zone:hitBack()?'body':'empty',side:px<559?-1:1};
    const offset=Math.max(-6,this.cutOffset);
    const mapped=this.flat && offset ? (py-offset)/(1-offset/this.pivot) : py;
    const pt=this.flat?{x:px-(this.pivot-py)*this.weight,y:mapped+flatLift(mapped,this.stretch)}:this.rig.local(px,py);
    const [dx,dy]=this.faceOffset;
    const x=pt.x-dx,y=pt.y-dy;
    const side=x<559?-1:1;
    const mask=this.listening ? this.wearing!.M02.alpha :
      this.wearing && pt.y<musicHeadHeight ? this.wearing.M01.alpha : this.mask;
    if(this.disposed||pt.x<0||pt.x>=W||pt.y<0||pt.y>=H||
       (this.layer?.alphaAt(pt.x,pt.y)??mask[Math.floor(pt.y)*W+Math.floor(pt.x)])<48)
      return {zone:hitBack()?'body':'empty',side};
    const zone=bodyZone(pt.x,pt.y,0,arms);
    if(zone==='hand'||this.layer?.raisedAt?.(pt.x,pt.y)) return {zone:'hand',side};
    if(y>232 && ((x-561)/114)**2+((y-293)/94)**2<1) return {zone:'cheek',side};
    if(y<361 && x>306 && x<814)return {zone:'head',side};
    return {zone,side};
  }
}
