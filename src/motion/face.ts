// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior';
import type { ExpressionPatches } from './expressions';
import { lids, lowerLine, mouth, shyCheeks } from './reactions/accents';

// Coordinates are in the original 1086 × 1448 drawing. Only this atlas is
// updated when the eyes, lips or expression change. The source stays immutable.
export const PATCH = { x: 415, y: 182, w: 298, h: 177 };
export const IRIS_HIDDEN = .86;

export interface FaceAsymmetry {
  browL: number;
  browR: number;
  drowsyL: number;
  drowsyR: number;
  mouthAngle: number;
  mouthSqueeze: number;
  // Transparent lash pair registered to PATCH, with each eye in its own half.
  closed?: { art: HTMLCanvasElement; stroke: number };
}
const limit = (v:number) => Math.max(0,Math.min(1,v));
const ease = (v:number) => (v=limit(v),v*v*(3-2*v));
type Pen = CanvasRenderingContext2D;

function dab(c:Pen,x:number,y:number,w:number,h:number,color:string,opacity:number) {
  if(opacity<=0.001)return;
  c.save(); c.translate(x,y); c.scale(w,h);
  const g = c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color); g.addColorStop(.53,color); g.addColorStop(1,color+'00');
  c.globalAlpha*=opacity;c.fillStyle=g;c.fillRect(-1,-1,2,2); c.restore();
}

interface Eye {
  // local positive x always goes from temple to nose
  x:number; y:number; side:number;
  cut:string; irisX:number; irisY:number;
}
const eyes:Eye[]=[
  {x:434,y:237,side:1,irisX:495,irisY:266,
   cut:'M471 250 C480 246.2 501 246.2 516 255.5 C521 274 513 290 497 291 Q475 294 471 269 Q465 269 469 261 Z'},
  {x:687,y:232,side:-1,irisX:633,irisY:262,
   cut:'M609 252.5 C621 246.2 642 241.8 655 246 C660 260 652 284 637 286 Q611 289 609 266 Q603 261 609 256 Z'}
];

// The source ink crosses two different locks above the temples. Each side
// needs its own line ends when the eye is closed, even in a straight pose.
function fringe(c:Pen,right:boolean) {
  const paint=(color:string,d:string)=>{c.fillStyle=color;c.fill(new Path2D(d))};
  const silk=c.createLinearGradient(0,0,17,0);
  silk.addColorStop(0,right?'#e1d3d8':'#c9bac7');
  silk.addColorStop(.24,right?'#dfd0d5':'#c8bbc9');
  silk.addColorStop(.47,right?'#dfd0d5':'#d1c5d3');
  silk.addColorStop(.62,right?'#e1d5d9':'#8e8094');
  silk.addColorStop(.78,right?'#aa9ba8':'#95798b');
  silk.addColorStop(1,right?'#bfaab3':'#c19799');
  c.fillStyle=silk;
  c.fill(new Path2D(right?'M-3 5 H17 Q12 17 18 36 L-3 39Z':'M-3 5 H11 Q11 20 18 37 L-3 39Z'));
  if(right){
    paint('#8f8196','M17 4 Q12.7 15 13.3 36 Q10.3 18 17 4Z');
    paint('#efcfc5','M17 5 Q14 16 22 32 Q17 23 15 14Z');
    paint('#a77570','M16 19 Q18 31 27 56 Q15 31 16 19');
    paint('#e6d9da','M65 -3 L74 -2 Q70 8 68 18 Z');
    paint('#998493','M65 -2 Q66 6 68 18 Q66 13 64 -1 Z');
    paint('#ab929b','M73 0 L68 18 L75 -1Z');
    paint('#ae9597','M45 -8 Q41 -1 31 6 Q37 1 44 -9Z');
  }else{
    paint('#89798f','M-2 10 Q-.6 18 4.5 28 Q.8 25 -2 15Z');
    paint('#837185','M10 5 Q10 20 12 33 Q8 18 10 5Z');
    paint('#a6645e','M12 20 Q17 34 32 60 Q18 39 12 24Z');
    paint('#e9dde0','M21 -3 L29 -2 Q27 9 34 22 Q25 11 21 -3Z');
    paint('#8a7280','M20 -4 Q23 7 34 22 Q24 10 20 -4Z');
    paint('#927d89','M28 -2 Q27 9 34 23 Q29 8 30 -2Z');
    paint('#9c8694','M35 -6 Q36 3 39 11 L37 -6Z');
    paint('#b39da4','M59 -4 L62 5 L61 -3Z');
  }
}

function eyeBed(c:Pen,e:Eye) {
  const r=e.side<0;
  c.save();c.translate(e.x,e.y);c.scale(e.side,1);
  // Match the edge of the original ink at each temple. Preserve the short
  // locks beyond the tips, including the eye crease above the original line.
  c.save();
  c.beginPath();
  c.moveTo(-1,14);
  if(r){
    c.bezierCurveTo(14,13,23,0,42,.4);c.bezierCurveTo(69,-.5,88,8,96,27);
  }else{
    c.bezierCurveTo(16,10,28,-2.4,47,-1);c.bezierCurveTo(73,-1,86,8,96,24);
  }
  c.lineTo(92,46);c.quadraticCurveTo(77,61,37,56);
  if(r) c.bezierCurveTo(18,51,28,34,12,24);
  else c.bezierCurveTo(24,53,19,36,11,22);
  c.lineTo(-1,18);c.closePath();c.clip();
  const skin=c.createLinearGradient(52,-3,53,56);
  skin.addColorStop(0,'#fff1e4');skin.addColorStop(.27,'#ffede2');
  skin.addColorStop(.7,'#fcf1e9');skin.addColorStop(1,'#fdf1e8');
  c.fillStyle=skin; c.fillRect(-2,-4,100,65);
  const shadow=c.createLinearGradient(6,15,37,17);
  shadow.addColorStop(0,r?'#d5c6d1':'#ded0d6');
  shadow.addColorStop(.53,'#f5dcd6');shadow.addColorStop(1,'rgba(252,237,228,0)');
  c.fillStyle=shadow;c.fillRect(0,-4,42,61);
  fringe(c,r);
  c.restore();
  c.restore();
}

// The pupil keeps its size. Lids track the eye independently of the blink.
// At mid blink the inner and outer corners are still lower than the crown.
function eye(c:Pen, source:HTMLImageElement, e:Eye, pose:Pose, lidX:number,lidY:number, clean:number) {
  const k=limit(pose.blink), r=e.side<0;
  // The notebook is close to the chin. Let the lower rim hide the bottom
  // of each iris. Keep both canthi and the distance between pupils fixed.
  // Preserve the original page response for archived poses. The new hold
  // keeps a sliver of the lower iris highlight beneath a slightly lower lid.
  const page=limit(pose.page??0), read=limit(pose.reading??0);
  const dx=pose.gazeX*(7.5+page*6);
  const dy=pose.gazeY*(5.86-.9*Math.max(0,pose.gazeY))+page*8.2-read*2.15;
  const turn=lidX*e.side, down=Math.max(0,lidY), up=Math.max(0,-lidY);
  const v=(a:number,b:number,d:number)=>a*(1-k)*(1-k)+2*b*k*(1-k)+d*k*k;
  const late=ease((k-.42)/.58);
  const shape=(a:number,middle:number,end:number)=>a+(middle-a)*k+late*(end-middle);
  const relaxed=pose.drowsiness??0;
  const open=pose.features?.open??0
  const slant=pose.features?.slant??0
  const lift=down*(11.2+page*3.32)-up*2.75-Math.max(0,pose.brow)*1.4+relaxed*11.8+read*1.25-open*.61;
  // In the white uniform reference the closed eye smiles
  // upward. The lower lid rises to meet the lash, keeping its outer flick.
  const joy=pose.eyeAccent==='laugh' ? pose.patSmile?.crescent ?? 1 : 0;
  const curve=(normal:number,laugh:number)=>normal*(1-joy)+laugh*joy;
  const calm=pose.eyeAccent==='resigned';
  const sad=pose.eyeAccent==='sad';
  const surprised=pose.eyeAccent==='surprised';
  const surpK=surprised?ease(Math.max(0,open)/3.0)*(1-k):0;
  // A slightly oblique upper rim when the eyes return from the finger.
  // Keep the outer canthus firm. Both irises still track the same point.
  const caution=pose.eyeAccent==='remind'?ease((relaxed-.19)/.47)*(1-k):0;
  let high=sad ? shape((r?1.8:0)+lift+turn*1.45,30,39.4)
    : calm ? shape((r?1.8:0)+lift+turn*1.45,24,37.2)
    : shape((r?1.8:0)+lift+turn*1.45-3.4*caution+slant*.79-3.2*surpK,30,54);
  let arch=sad ? shape(2+lift-pose.brow*1.7-turn*1.35,27,34.4)
    : calm ? shape(2+lift-pose.brow*1.7-turn*1.35,23,38.8)
    : shape(2+lift-pose.brow*1.7-turn*1.35+4.8*caution+slant*.84-3.0*surpK,26,53);
  let inner=sad ? v((r?28:26)+down*1.6-turn*.7+relaxed*3.9,31,32.5)
    : calm ? v((r?28:26)+down*1.6-turn*.7+relaxed*3.9,32,37.8)
    : v((r?28:26)+down*1.6-turn*.7+relaxed*3.9+1.7*page+3.15*caution-slant*.12-1.2*surpK,30,36);
  let outer=sad ? v((r?21:20)+down*3+turn*.68+relaxed*6.3,34,41.8)
    : calm ? v((r?21:20)+down*3+turn*.68+relaxed*6.3,30,33.8)
    : v((r?21:20)+down*3+turn*.68+relaxed*6.3+.5*page-2.2*caution-slant*1.08-1.0*surpK,34,35);
  const nose=v(r?94:93,92,92);
  const corner=v(19,20,20);
  let lower=v(54.7+down*.88-up*4.36+page*.7+read*.38+open*.44,54,48);
  if(joy){
    high=curve(high,v((r?1.8:0)+lift+turn*1.45,22,26.0));
    arch=curve(arch,v(2+lift-pose.brow*1.7-turn*1.35,21.5,27.4));
    inner=curve(inner,v((r?28:26)+down*1.6-turn*.7+relaxed*3.9,32,35.2));
    outer=curve(outer,v((r?21:20)+down*3+turn*.68+relaxed*6.3,33,37.8));
    lower=curve(lower,v(54.7+down*.88-up*4.36,46,30.0));
  }
  const accent=pose.features?.accent
  if(accent) [outer,high,arch,inner,lower]=lids(pose,r,[outer,high,arch,inner,lower])
  const shy=accent?.id===1 ? accent.k*(1-ease(k/.64)) : 0
  const a=39+turn*3.8*(1-k)-shy*6, b=70+turn*3*(1-k)+shy*8;
  const straight=lowerLine(pose)
  c.save();c.translate(e.x,e.y);c.scale(e.side,1);
  if(k<IRIS_HIDDEN) {
    c.save();
    const visible=new Path2D();
    visible.moveTo(corner,outer);
    visible.bezierCurveTo(a,high-.35,b,arch-.35,nose,inner);
    visible.bezierCurveTo(88,v(46-5*page-read*.9,50,45),74,lower+.1,56,lower);
    visible.bezierCurveTo(35,lower,29,v(47-4*page-read*.9,49,46),corner,outer);
    c.clip(visible);
    const closing=curve(.63,.34);
    if(k>closing){
      // As the lashes meet, the visible slit closes at the corners first.
      // Keep iris, highlight and white opaque throughout the blink.
      const gap=curve(32,47)*(1-ease((k-closing)/curve(.23,.52)));
      c.beginPath();c.moveTo(corner,outer);
      c.bezierCurveTo(a,high+gap,b,arch+gap,nose,inner);
      c.lineTo(nose,0);c.lineTo(corner,0);c.closePath();c.clip();
    }
    const lidHeight=.125*(outer+inner)+.375*(high+arch);
    const sclera=c.createLinearGradient(54,lidHeight,54,lidHeight+24);
    sclera.addColorStop(0,'#c8bac5');sclera.addColorStop(.36,'#eee7e9');
    sclera.addColorStop(.76,'#fffdfb');sclera.addColorStop(1,'#fffefb');
    c.fillStyle=sclera;c.fillRect(15,0,82,60);
    c.save();
    c.scale(e.side,1);c.translate(-e.x+dx,-e.y+dy);
    // Scale the painted iris about its own centre, inside the moving
    // eyelid clip. Never move the catchlights independently of the iris.
    const iris=pose.features?.iris??1
    if(iris!==1){
      c.translate(e.irisX,e.irisY)
      c.scale(iris,iris)
      c.translate(-e.irisX,-e.irisY)
    }
    // Extend each iris under its own lash with a gradient cap matching Idle-02's
    // sampled upper-iris tones (#54243a -> #783e56 -> #864058). During surprised
    // states, lower & tighten the cap slightly so the full-size iris shows a
    // crisp, restrained ~3-4px upper sclera sliver without shrinking the iris.
    const cap=ease(read*2.2);
    const capX=e.irisX-.7+(r?.1:-1.28)*cap;
    const capY=e.irisY-11-2.45*cap+4.5*surpK;
    const capRx=22.6+(r?.65:.43)*cap-.5*surpK;
    const capRy=21-4.5*surpK;
    const capGrad=c.createLinearGradient(capX,capY-capRy,capX,capY+capRy*.65);
    capGrad.addColorStop(0,'#54243a');
    capGrad.addColorStop(.38,'#6c364d');
    capGrad.addColorStop(.72,'#783e56');
    capGrad.addColorStop(1,'#864058');
    c.fillStyle=capGrad;
    c.beginPath();c.ellipse(capX,capY,capRx,capRy,0,0,Math.PI*2);c.fill();
    c.clip(new Path2D(e.cut));
    const x=e.irisX-32,y=e.irisY-30;
    c.drawImage(source,x,y,66,62,x,y,66,62);
    // Restrained optical refinement inside the original iris clip: preserves
    // Idle-02's red-violet palette across all poses without repainting the iris.
    const glint=.25+.75*(accent?.k??0);
    c.save();
    c.translate(e.irisX,e.irisY);
    const lowerGlow=c.createRadialGradient(0,14.5,1.5,0,14.5,16);
    lowerGlow.addColorStop(0,'rgba(255,224,206,0.16)');
    lowerGlow.addColorStop(.65,'rgba(253,198,178,0.08)');
    lowerGlow.addColorStop(1,'rgba(253,198,178,0)');
    c.globalAlpha=glint;
    c.fillStyle=lowerGlow;
    c.beginPath();c.ellipse(0,14.5,16,10,0,0,Math.PI*2);c.fill();
    c.globalAlpha=.18*glint;
    c.fillStyle='#381526';
    c.beginPath();c.ellipse(0,.8,2.2,3,0,0,Math.PI*2);c.fill();
    c.globalAlpha=.22*glint;
    c.fillStyle='#fff9f2';
    c.beginPath();c.ellipse(-12.5,-6.5,2.4,2,-.35,0,Math.PI*2);c.fill();
    c.restore();
    c.restore();
    const sh=c.createLinearGradient(0,lidHeight,0,lidHeight+(surprised?8:12));
    sh.addColorStop(0,surprised?'rgba(72,24,49,.15)':'rgba(72,24,49,.23)');sh.addColorStop(1,'rgba(72,24,49,0)');
    c.fillStyle=sh;c.fillRect(15,0,84,57);c.restore();
  }

  const fade=c.createLinearGradient(1,0,94,0);
  fade.addColorStop(.07,'#ad6c6d');fade.addColorStop(.23,'#682c3c');
  fade.addColorStop(.68,'#552236');fade.addColorStop(1,'#a05048');
  c.fillStyle=fade;
  // Shorten the ink past the outer canthus only. The right lock sits
  // slightly farther in. The closed lash already has a shorter flick.
  const trim=(calm||sad)?(r?v(8.5,7.2,6.2):v(7,6.0,5.2)):(r?v(8.5,7,4.3):v(7,6,3.5));
  const bow=joy*ease((k-.25)/.68);
  const tip=(sad?v(0,1.5,4.5):calm?v(0,.8,2.2):v(0,1,7))+trim-1.45*bow;
  const tipY=outer-(sad?v(r?5.4:3.4,2.5,-1.2):calm?v(r?5.4:3.4,4.2,2.4):v(r?5.4:3.4,6,3))+1.3*bow;
  const shoulder=.57*outer+.35*high+.08*arch-9+3*k+straight*3.7;
  const top1=high-4.35-curve(sad?2.0:calm?1.4:6,3.6)*k-.45*bow-straight*.95;
  const top2=arch-2.4-curve(sad?1.8:calm?1.6:4,.8)*k+.25*bow-straight*1.65;
  c.beginPath();c.moveTo(tip,tipY);
  c.bezierCurveTo(10+trim*.52+2*k,tipY-1.4+2*k-2*bow,18,shoulder+(shoulder-top1)*.75+2.4*bow,30,shoulder);
  if(shy){
    // 160034: split the ordinary curve at its midpoint. As the eyes
    // open, broaden the crest and move the turn towards the inner lid.
    const mix=(a:number,b:number)=>a+(b-a)*shy
    const middle=(shoulder+3*top1+3*top2+inner)/8
    const peak=mix(middle,-1.65)
    const left=mix((shoulder+2*top1+top2)/4,-1.65)
    c.bezierCurveTo(38,mix((shoulder+top1)/2,-.9),
      mix(49.75,45),left,mix((399+nose)/8,56),peak)
    c.bezierCurveTo(mix((46+154+nose)/4,76),2*peak-left,
      mix((77+nose)/2,86),mix((top2+inner)/2,1.3),nose,inner)
  }else c.bezierCurveTo(46,top1,77,top2,nose,inner);
  c.bezierCurveTo(b,arch+.95,a,high+1.3,corner+3.7*bow,outer+.7+1.6*bow);
  c.lineTo(corner+v(6,5,1)+3.8*bow,outer+v(13.4,7,5)+1.0*bow);
  c.quadraticCurveTo(11+trim*.56,outer+v(1.45,1.2,.8)+1.52*bow,tip,tipY);c.closePath();c.fill();
  // Small, separate flicks break up the silhouette of the lash.
  c.globalAlpha=.54*(1-ease((k-.07)/.38)); c.fillStyle='#884152'; c.beginPath();
  c.moveTo(nose-22,arch+4);c.quadraticCurveTo(nose-12,inner-18+page*2,nose+1,inner-8+page*2);
  c.quadraticCurveTo(nose-8,inner-14+page*2,nose-22,arch+4);c.fill();
  c.globalAlpha=.43*late*(1-bow*.74);c.beginPath();
  c.moveTo(tip+3,tipY+1);c.quadraticCurveTo(19,tipY+2,29,outer+2);
  c.quadraticCurveTo(16,tipY+4,tip+3,tipY+1);c.fill();
  // Foreground bangs crossing the lash are kept on top.
  c.globalAlpha=.50*(1-ease((k+.27*down)/.33));c.fillStyle='#a08b9e';
  c.fill(new Path2D(r?'M69 .8 Q70 7 68.5 14 L67 5Z':'M23 4 Q25 9 30 17 Q26 15 23 4Z'));
  // Fade the old crease with the last sliver of iris, retaining the
  // expression's own lash arc and outer flick on the clean lid.
  c.globalAlpha=(1-clean)*(sad?0.52*ease(k*3.5):calm?0.11*ease(k*4):(.44+.17*bow)*ease(k*4+down*.45+relaxed*.63));
  c.fillStyle=sad?'#b97c73':'#bd776d';c.beginPath();
  if(sad){
    // Inner-high, outer-drooping soft crease focused on the inner 68% of the lid.
    c.moveTo(34,outer-11.8);
    c.bezierCurveTo(52,high-11.4,72,arch-11.2,88,inner-10.8);
    c.bezierCurveTo(72,arch-9.7,52,high-10.1,34,outer-11.8);
  }else if(calm){
    c.moveTo(28,outer-11);
    c.bezierCurveTo(a+3,outer-13,b,inner-14,83,inner-12);
    c.bezierCurveTo(b,inner-12.8,a+3,outer-11.8,28,outer-11);
  }else{
    c.moveTo(26,outer-11);
    c.bezierCurveTo(a+3,high-12.5,b,arch-12.6,85,inner-14);
    c.bezierCurveTo(b,arch-11.1,a+3,high-11.3,26,outer-11);
  }
  c.fill();

  if(k<.84){
    const slide=(e.irisX-e.x+dx)*e.side;
    // Follow the lower lid, not the full horizontal scan of the pupil.
    // Increase curvature at both ends without moving the middle of the stroke.
    const offset=slide-55, center=55+offset*.79+read*(1-offset*.66);
    const yf=lower-offset*offset*.009*(1-read)-.22-read*.09;
    const tilt=-offset*(.014-.012*read)*(1-straight);
    const span=15.5+3*down-Math.abs(offset)*.21+page*1.9-read*.35;
    const bow=read*(4.1-Math.abs(offset)*.08);
    c.translate(center,yf);c.rotate(tilt);
    if(straight)c.scale(1+.19*straight,1+.18*straight)
    c.globalAlpha=(1-ease((k-.39)/.42))*(.60+.39*straight+.19*down-.34*up-read*.08);
    c.fillStyle='#713541';c.beginPath();
    c.moveTo(-span,-1.95-page*.9-bow+straight*1.17);
    c.bezierCurveTo(-span*.54,1.53+bow/3,span*.65,.92+bow/3,span,-1.98-page*.8-bow+straight*1.17);
    c.bezierCurveTo(span*.4,-.6+bow/3,-span*.52,-.42+bow/3,-span,-1.95-page*.9-bow+straight*1.17);
    c.fill();
  }
  c.restore();
}

// The six close-ups differ in how much of the cheek catches colour.
// Fade to transparent before the hairline and the separate lip patch.
function cheekColour(c:Pen, tint:number, strength:number) {
  if (tint < .005) return
  c.save()
  for (const side of [-1,1]) {
    const x=side<0 ? 499 : 632
    const y=side<0 ? 304 : 301
    c.save()
    c.translate(x,y)
    c.rotate(-.07*side)
    c.scale(43+12*tint,20+2*tint)
    const wash=c.createRadialGradient(0,0,0,0,0,1)
    wash.addColorStop(0,'rgba(250,131,112,.38)')
    wash.addColorStop(.42,'rgba(251,143,118,.27)')
    wash.addColorStop(.77,'rgba(249,160,126,.1)')
    wash.addColorStop(1,'rgba(255,179,147,0)')
    c.globalAlpha=tint
    c.fillStyle=wash
    c.fillRect(-1,-1,2,2)
    c.restore()
    // Taper the independent tilted lines and break them around the glint.
    c.fillStyle='#ce645e'
    for (const [a,b,length,weight] of [[-17,3,11,.62],[-12,5,15,.86],[-4,5,13,.78],[5,3,10,.52]]) {
      c.globalAlpha=(.25*tint+.19*strength)*weight
      c.beginPath()
      c.moveTo(x+a,y+b)
      c.quadraticCurveTo(x+a+length*.55,y+b-2,x+a+length,y+b-7)
      c.quadraticCurveTo(x+a+length*.48,y+b-5,x+a,y+b)
      c.fill()
    }
    c.globalAlpha=.88*ease(tint*1.48)
    c.fillStyle='#fffdf9'
    c.beginPath()
    c.ellipse(x+side*19,y+1.8,1.85,1.24,-.25,0,Math.PI*2)
    c.fill()
  }
  c.restore()
}

// Compact rosy-peach radial blush for P2-17 HD patch.
// Zero hatch lines, zero white dots, stays cleanly below the dark-crimson dot eyes.
function patchSoftBlush(c:Pen, tint:number) {
  if (tint < .005) return
  c.save()
  for (const side of [-1, 1]) {
    const x = side < 0 ? 499 : 631
    const y = side < 0 ? 307 : 304
    c.save()
    c.translate(x, y)
    c.rotate(-.06 * side)
    c.scale(44, 18)
    const wash = c.createRadialGradient(0, 0, 0, 0, 0, 1)
    wash.addColorStop(0, 'rgba(250,136,128,.38)')
    wash.addColorStop(.45, 'rgba(254,164,148,.25)')
    wash.addColorStop(.78, 'rgba(255,194,178,.09)')
    wash.addColorStop(1, 'rgba(255,214,200,0)')
    c.globalAlpha = tint
    c.fillStyle = wash
    c.fillRect(-1, -1, 2, 2)
    c.restore()
  }
  c.restore()
}

// Pure translucent peach-pink gradient blush for P0-12: zero hatch lines, zero cheek dots.
function softWashCheeks(c:Pen, tint:number) {
  if (tint < .005) return
  c.save()
  for (const side of [-1, 1]) {
    const x = side < 0 ? 499 : 632
    const y = side < 0 ? 306 : 303
    c.save()
    c.translate(x, y)
    c.rotate(-.08 * side)
    c.scale(56, 23)
    const wash = c.createRadialGradient(0, 0, 0, 0, 0, 1)
    wash.addColorStop(0, 'rgba(251,142,118,.38)')
    wash.addColorStop(.42, 'rgba(255,164,132,.26)')
    wash.addColorStop(.76, 'rgba(255,186,152,.11)')
    wash.addColorStop(1, 'rgba(255,210,175,0)')
    c.globalAlpha = tint
    c.fillStyle = wash
    c.fillRect(-1, -1, 2, 2)
    c.restore()
  }
  c.restore()
}

// Three or four fine, tapered strokes under each eye. The strokes share the
// paper's slant but have different length and pressure on the two cheekbones.
const hatching=[
  [474.7,299.8,17.5,8.5,.7], [477.3,298.6,24.6,11.4,1], [483.1,298.5,23.7,11.3,.91], [490.2,299.8,14.6,6.8,.68],
  [618.2,296.7,16,7.2,.59], [621.8,295.1,24.2,11.1,.91], [627.7,294.5,21.2,10.1,1], [634,295,15.5,6.9,.73],
];
function cheeks(c:Pen,strength:number){
  const opacity=ease((strength-.08)/.8);
  if(opacity<.002)return;
  c.save();
  c.fillStyle='#d87b7b';
  for(const [x,y,dx,dy,weight] of hatching){
    c.globalAlpha=.39*weight*opacity;
    c.beginPath(); c.moveTo(x,y);
    c.quadraticCurveTo(x+dx*.49,y+dy*.49+1.16,x+dx,y+dy);
    c.quadraticCurveTo(x+dx*.59,y+dy*.59-1.15,x,y);
    c.fill();
  }
  c.restore();
}

function styledMouth(c:Pen, p:Pose): boolean {
  const style = p.features?.mouthStyle
  if (!style || style === 'default') return false
  if (style === 'sighSmile') {
    const open = ease(p.mouth / 0.22)
    if (open < 0.04) return false
    c.save()
    const hw = 10.8 + 2.6 * open
    const topY = -2.2 * open
    const botY = 5.4 + 2.4 * open
    const rightLift = -1.2 * open
    const g = c.createLinearGradient(0, topY, 0, botY)
    g.addColorStop(0, '#e6a294')
    g.addColorStop(0.5, '#fccbb7')
    g.addColorStop(1, '#ffe4d1')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(-hw, 0.7)
    c.quadraticCurveTo(0, topY, hw, 0.5 + rightLift)
    c.quadraticCurveTo(1.2, botY, -hw, 0.7)
    c.closePath()
    c.fill()
    c.strokeStyle = '#985751'
    c.lineWidth = 1.08
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(-hw, 0.7)
    c.quadraticCurveTo(0, topY, hw, 0.5 + rightLift)
    c.stroke()
    c.strokeStyle = 'rgba(152,87,81,0.34)'
    c.lineWidth = 0.85
    c.beginPath()
    c.moveTo(-hw * 0.85, 1.0)
    c.quadraticCurveTo(1.2, botY * 0.96, hw * 0.85, 0.8 + rightLift * 0.8)
    c.stroke()
    c.restore()
    return true
  }
  if (style === 'laughPetite') {
    const open = ease(p.mouth / 0.16)
    if (open < 0.04) return false
    c.save()
    const hw = 8.4 + 1.6 * open
    const depth = 3.2 + 1.6 * open
    // P0-04 irregular petite chuckle: near-flat upper edge with crisp left-corner
    // accent and a tiny asymmetric lower-right fuller pink wedge.
    const g = c.createLinearGradient(0, -1, 0, depth)
    g.addColorStop(0, '#f4b29f')
    g.addColorStop(0.55, '#fdd4c2')
    g.addColorStop(1, '#fee8d8')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(-hw, -0.2)
    c.quadraticCurveTo(-1, -0.7, hw, -0.5)
    c.quadraticCurveTo(hw * 0.55, depth, 1.4, depth * 0.96)
    c.quadraticCurveTo(-hw * 0.55, depth * 0.52, -hw, -0.2)
    c.closePath()
    c.fill()
    c.strokeStyle = '#9c5c56'
    c.lineWidth = 1.02
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(-hw, -0.2)
    c.quadraticCurveTo(-1, -0.7, hw, -0.5)
    c.stroke()
    // Subtle crisp left-corner anchor matching P0-04's tiny irregular chuckle
    c.fillStyle = '#8b4e4a'
    c.beginPath()
    c.ellipse(-hw + 0.6, 0.2, 1.15, 0.75, 0.15, 0, Math.PI * 2)
    c.fill()
    c.restore()
    return true
  }
  if (style === 'miniPout') {
    const k = ease((p.features?.pout ?? 0) / 0.5)
    if (k < 0.04) return false
    c.save()
    c.globalAlpha *= k
    // Official P0-12 pure tiny centered dot (zero long stroked arc)
    c.fillStyle = '#a16560'
    c.beginPath()
    c.ellipse(0, 0.4, 2.2, 1.55, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#cca098'
    c.beginPath()
    c.ellipse(0.2, 0.5, 1.2, 0.85, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#e3b5a390'
    c.beginPath()
    c.ellipse(0, 2.7, 1.9, 0.45, 0, 0, Math.PI * 2)
    c.fill()
    c.restore()
    return true
  }
  if (style === 'tinyO') {
    const open = ease(p.mouth / 0.16)
    if (open < 0.04) return false
    c.save()
    const rx = 2.9 + 0.9 * open
    const ry = 3.2 + 1.1 * open
    const g = c.createRadialGradient(0, 0.6, 0.4, 0, 0.4, ry)
    g.addColorStop(0, '#fff3eb')
    g.addColorStop(0.55, '#fce3d8')
    g.addColorStop(1, '#e8a89d')
    c.fillStyle = g
    c.beginPath()
    c.ellipse(0, 0.4, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = '#9c605b'
    c.lineWidth = 0.95
    c.stroke()
    c.fillStyle = '#e6beb066'
    c.beginPath()
    c.ellipse(0, ry + 1.8, 2.1, 0.45, 0, 0, Math.PI * 2)
    c.fill()
    c.restore()
    return true
  }
  if (style === 'sadDot') {
    const k = ease(Math.max(Math.abs(p.smile), p.features?.pout ?? 0) / 0.35)
    if (k < 0.04) return false
    c.save()
    c.globalAlpha *= k
    c.fillStyle = '#d49a9266'
    c.beginPath()
    c.ellipse(0, 0.5, 1.8, 0.65, 0, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = '#9e635d'
    c.lineWidth = 1.1
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(-4.6, 1.0)
    c.quadraticCurveTo(0, -0.5, 4.6, 1.1)
    c.stroke()
    c.fillStyle = '#e6beb080'
    c.beginPath()
    c.ellipse(0, 2.8, 2.2, 0.48, 0, 0, Math.PI * 2)
    c.fill()
    c.restore()
    return true
  }
  return false
}

// Anchor the top of a syllable just behind the smile. Only the bottom edge
// drops with the jaw. Rounded vowels tuck the corners in before the opening.
function lips(c:Pen,p:Pose,asym?:FaceAsymmetry,gentle=0) {
  // E03 is a short, silent smile. Never synthesize a spoken syllable or
  // alter an existing mouth track to get the small opening in the drawing.
  const smile=p.smile+(.48-p.smile)*gentle, m=limit(p.mouth+(.185-p.mouth)*gentle), shape=p.mouthShape??0;
  const read=limit(p.reading??0);
  const customMouth=p.features?.mouthStyle && p.features.mouthStyle!=='default';
  // Keep the ink visible through smile=0 while she reads.
  const change=Math.max(read,ease(Math.abs(smile)*6+m*10+(customMouth?(p.features?.pout??0)*6:0)));
  if(!change)return;
  c.save();
  dab(c,568,342,30,10,'#fdf5eb',change);
  c.globalAlpha=change;
  const talk=ease(m/.22);
  // A closed page smile adds at most ±0.35 px of tilt at the corners.
  const hint=read*ease(smile/.7)*(1-talk);
  c.translate(568.3,342.1);
  if(asym){c.rotate(asym.mouthAngle);c.scale(asym.mouthSqueeze,1);}
  if(gentle)c.scale(1-.19*gentle,1);
  c.rotate(-.043-.023*hint);
  if(customMouth && styledMouth(c,p)){c.restore();return}
  if(p.features?.accent && mouth(c,p)){c.restore();return}
  const round=Math.max(-shape,0)*talk, spread=Math.max(shape,0)*talk;
  // The brief crescent at the end of the pat borrows only the smiling eyes.
  const laughter=p.eyeAccent==='laugh' && !p.patSmile ? talk*(1-gentle) : 0;
  const width=(p.features?.width??1)*(14+smile*1.9-2.6*talk-5.4*round+2.4*spread)*(1-.105*laughter);
  const pout=p.features?.pout??0;
  const bend=(1.42+smile*1.92-3.6*pout)*(1-talk);
  const base=-smile*2.54*(1-.66*talk);
  // Share additional opening between upper and lower lip to stay
  // inside the patch without dropping the chin or stretching the face.
  const opening=limit(m/.57)*(11.4+round*3.7-spread*2.15);
  const depth=opening*(p.features?.depth??1);
  const top=base+bend-(m*4.25+round*1.47)+.63*spread-(depth-opening)*.49;
  const bottom=top+depth;
  const edge=base-(depth-opening)*.49-(p.features?.curl??0)*talk*1.94+bend*.09+depth*(.032+round*.14-spread*.065)-laughter*2.35;
  const control=(.45+.21*talk+.18*round+.08*spread-.18*pout)*width;
  // Cubic control heights are measured from the corner chord.
  const crown=edge+(top-edge)*4/3;
  const floor=edge+(bottom-edge)*4/3;
  if(depth>.3) {
    const g=c.createLinearGradient(0,top,0,bottom);
    g.addColorStop(0,'#a74850');g.addColorStop(.22,laughter?'#e9998d':'#dc7975');
    g.addColorStop(.64,laughter?'#ffccaf':'#ffb3a3');g.addColorStop(1,laughter?'#fff1d9':'#ffe0c9');
    c.fillStyle=g;
    c.beginPath(); c.moveTo(-width,edge);
    c.bezierCurveTo(-control,crown,control,crown,width,edge);
    c.bezierCurveTo(control*.94,floor,-control*.94,floor,-width,edge);c.fill();
    // Only the corners carry ink on the lower edge.
    const lower=c.createLinearGradient(-width,0,width,0);
    lower.addColorStop(0,'#8f4541');lower.addColorStop(.34,'#ca827333');
    lower.addColorStop(.66,'#ca827333');lower.addColorStop(1,'#8f4541');
    if(p.features && depth>8){
      const warmth=ease((depth-8)/7)
      lower.addColorStop(.5,'rgba(156,78,69,'+(.2+.43*warmth)+')')
      c.lineWidth=(.88+.34*warmth)*talk
    }else c.lineWidth=.88*talk
    c.strokeStyle=lower;
    c.beginPath();c.moveTo(width,edge);
    c.bezierCurveTo(control*.94,floor,-control*.94,floor,-width,edge);c.stroke();
  }
  if(pout>.35){
    c.save()
    c.globalAlpha*=.52*ease((pout-.35)/.65)
    c.fillStyle='#de938b'
    c.beginPath()
    c.moveTo(-4,base+1.4)
    c.quadraticCurveTo(0,base+4.1,4,base+1.3)
    c.quadraticCurveTo(0,base+1.9,-4,base+1.4)
    c.fill()
    c.restore()
  }
  const ink=c.createLinearGradient(-width,0,width,0);
  ink.addColorStop(0,'#b96359');ink.addColorStop(.4,'#97483f');
  ink.addColorStop(.49,'rgba(154,73,66,'+(.46+.54*talk+.10*hint)+')');ink.addColorStop(.6,'#9b4640');ink.addColorStop(1,'#ac5549');
  c.lineWidth=1.14-.28*talk+.09*hint;c.lineCap='round';c.strokeStyle=ink;
  c.beginPath();c.moveTo(-width,edge);
  c.bezierCurveTo(-control,crown,control,crown,width,edge);c.stroke();
  c.restore();
  const softness = p.patSmile?.lipSoftness
  if (softness) {
    c.save()
    c.translate(568.1, 342.9)
    c.scale(5.6, 2.45)
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
    g.addColorStop(0, '#fdf5ebf5')
    g.addColorStop(.44, '#fdf5ebb0')
    g.addColorStop(1, '#fdf5eb00')
    c.globalAlpha *= softness
    c.fillStyle = g
    c.fillRect(-1, -1, 2, 2)
    c.restore()
  }
}

// Build once per Face from Idle-02: vertically inpaint the ~6px original brow
// band so silver bangs strands stay 100% intact when erasing the resting brow,
// and build a feathered foreground bangs layer to veil new brows naturally.
function pieceY(pts: readonly (readonly [number, number])[], x: number): number {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x <= x1) return y0 + (y1 - y0) * ((x - x0) / (x1 - x0));
  }
  return pts[pts.length - 1][1];
}

function buildBrowLayers(source: HTMLImageElement) {
  const clean = document.createElement('canvas');
  clean.width = PATCH.w; clean.height = PATCH.h;
  const cctx = clean.getContext('2d', { willReadFrequently: true })!;
  cctx.drawImage(source, PATCH.x, PATCH.y, PATCH.w, PATCH.h, 0, 0, PATCH.w, PATCH.h);

  const img = cctx.getImageData(0, 0, PATCH.w, PATCH.h);
  const d = img.data;
  const orig = new Uint8ClampedArray(d);
  const boxes = [
    { x0: 464, x1: 530, y0: 194, y1: 226, pts: [[466, 211], [489, 210], [510, 212], [526, 216]] as const },
    { x0: 588, x1: 656, y0: 188, y1: 220, pts: [[592, 208], [614, 203], [626, 202], [646, 200]] as const },
  ];
  for (const box of boxes) {
    for (let gx = box.x0; gx <= box.x1; gx++) {
      const lx = gx - PATCH.x;
      if (lx < 0 || lx >= PATCH.w) continue;
      const yb = pieceY(box.pts, gx);
      const yTop = Math.max(box.y0, Math.round(yb - 6));
      const yBot = Math.min(box.y1, Math.round(yb + 6));
      const topIdx = ((yTop - PATCH.y) * PATCH.w + lx) * 4;
      const botIdx = ((yBot - PATCH.y) * PATCH.w + lx) * 4;
      for (let gy = yTop; gy <= yBot; gy++) {
        const dist = Math.abs(gy - yb);
        if (dist > 5.5) continue;
        const w = dist <= 4.0 ? 1 : ease((5.5 - dist) / 1.5);
        const t = (gy - yTop) / Math.max(1, yBot - yTop);
        const idx = ((gy - PATCH.y) * PATCH.w + lx) * 4;
        for (let ch = 0; ch < 4; ch++) {
          const interp = orig[topIdx + ch] * (1 - t) + orig[botIdx + ch] * t;
          d[idx + ch] = Math.round(orig[idx + ch] * (1 - w) + interp * w);
        }
      }
    }
  }
  cctx.putImageData(img, 0, 0);

  const bangs = document.createElement('canvas');
  bangs.width = PATCH.w; bangs.height = PATCH.h;
  const bctx = bangs.getContext('2d')!;
  bctx.save();
  bctx.translate(-PATCH.x, -PATCH.y);
  // Clip to the 7 measured silver-lavender foreground bangs locks crossing the brows.
  bctx.beginPath();
  // Left L1, L2, L3, L4
  bctx.moveTo(466, 194); bctx.lineTo(475, 194); bctx.lineTo(473, 226); bctx.lineTo(466, 226); bctx.closePath();
  bctx.moveTo(484, 194); bctx.lineTo(496, 194); bctx.lineTo(495, 226); bctx.lineTo(486, 226); bctx.closePath();
  bctx.moveTo(508, 195); bctx.lineTo(513, 195); bctx.lineTo(514, 224); bctx.lineTo(509, 224); bctx.closePath();
  bctx.moveTo(516, 194); bctx.lineTo(523, 194); bctx.lineTo(524, 226); bctx.lineTo(518, 226); bctx.closePath();
  // Right R1, R2, R3
  bctx.moveTo(598, 188); bctx.lineTo(619, 188); bctx.lineTo(620, 220); bctx.lineTo(606, 220); bctx.closePath();
  bctx.moveTo(630, 188); bctx.lineTo(635, 188); bctx.lineTo(640, 220); bctx.lineTo(635, 220); bctx.closePath();
  bctx.moveTo(641, 188); bctx.lineTo(655, 188); bctx.lineTo(655, 220); bctx.lineTo(649, 220); bctx.closePath();
  bctx.clip();
  bctx.drawImage(clean, PATCH.x, PATCH.y);
  // Reinforce the sharpest foreground hair edge outlines so they stay crisp over new brows.
  bctx.lineCap = 'round';
  const strokeEdge = (color: string, width: number, x0: number, y0: number, x1: number, y1: number) => {
    bctx.strokeStyle = color; bctx.lineWidth = width;
    bctx.beginPath(); bctx.moveTo(x0, y0); bctx.lineTo(x1, y1); bctx.stroke();
  };
  strokeEdge('#a294a3', 1.1, 475, 195, 473, 225);
  strokeEdge('#a5919e', 1.1, 484, 195, 486, 225);
  strokeEdge('#bda5ab', 1.0, 496, 195, 495, 225);
  strokeEdge('#80697c', 1.3, 523, 195, 524, 225);
  strokeEdge('#ad99a9', 1.1, 598, 189, 606, 219);
  strokeEdge('#796571', 1.35, 619, 189, 620, 219);
  strokeEdge('#a595a0', 1.0, 635, 189, 640, 219);
  strokeEdge('#b8aaba', 1.1, 641, 189, 649, 219);
  bctx.restore();

  // Feather top and bottom edges of browBangs so it blends seamlessly with untouched forehead/eye fringe.
  bctx.save();
  bctx.globalCompositeOperation = 'destination-in';
  const fadeY = bctx.createLinearGradient(0, 188 - PATCH.y, 0, 226 - PATCH.y);
  fadeY.addColorStop(0, 'rgba(0,0,0,0)');
  fadeY.addColorStop(0.14, 'rgba(0,0,0,1)');
  fadeY.addColorStop(0.86, 'rgba(0,0,0,1)');
  fadeY.addColorStop(1, 'rgba(0,0,0,0)');
  bctx.fillStyle = fadeY;
  bctx.fillRect(0, 0, PATCH.w, PATCH.h);
  bctx.restore();

  return { clean, bangs };
}

export class Face {
  canvas=document.createElement('canvas');
  private pen:Pen;
  private last='';
  private lastLids?: HTMLCanvasElement;
  private browClean: HTMLCanvasElement;
  private browBangs: HTMLCanvasElement;
  private patches?: ExpressionPatches;
  constructor(private source:HTMLImageElement, patches?: ExpressionPatches) {
    this.canvas.width=PATCH.w*2; this.canvas.height=PATCH.h*2;
    this.pen=this.canvas.getContext('2d')!;
    this.pen.scale(2,2);this.pen.translate(-PATCH.x,-PATCH.y);
    const layers = buildBrowLayers(source);
    this.browClean = layers.clean;
    this.browBangs = layers.bangs;
    this.patches = patches;
  }
  setPatches(patches?: ExpressionPatches) {
    this.patches = patches;
    this.last = '';
  }
  paint(p:Pose,lidX=p.gazeX,lidY=p.gazeY,asym?:FaceAsymmetry) {
    const f=p.features
    if (p.patSmile) {
      const k = p.patSmile.lidWeight
      lidX = lidX * (1 - k) - .62 * k
      lidY = lidY * (1 - k) + .70 * k
    }
    const patchImg = p.facePatch ? this.patches?.[p.facePatch] : undefined;
    const closed=asym?.closed;
    const lids=!p.facePatch && !closed && p.lidArt ? this.patches?.[p.lidArt] : undefined;
    const weight=lids ? ease((p.blink-(IRIS_HIDDEN-.04))/.032) : 0;
    const gentle=p.lidArt==='gentle' && !p.speech && !p.mouth ? weight : 0;
    const baseKey=[
      p.facePatch??'',Number(Boolean(patchImg)),
      weight ? p.lidArt! : '',weight,gentle,
      p.patSmile?.lipSoftness??-1,
      p.patSmile?.crescent??0,
      p.variant??'',f?.accent?.id??-1,f?.accent?.k??0,f?.iris??1,f?.open??0,f?.slant??0,
      f?.width??1,f?.depth??1,f?.curl??0,f?.pout??0,f?.tint??0,
      f?.browStyle??'',f?.cheekStyle??'',f?.mouthStyle??'',
      Number(p.eyeAccent==='laugh'),Number(p.eyeAccent==='remind'),Number(p.eyeAccent==='resigned'),
      Number(p.eyeAccent==='surprised'),Number(p.eyeAccent==='sad'),
      lidX,lidY,p.blink,p.drowsiness??0,p.gazeX,p.gazeY,p.smile,p.blush,p.brow,p.mouth,p.mouthShape??0,p.page??0,p.reading??0
    ].map(v=>typeof v==='string'?v:Math.round(v*100)).join(',');
    const asymKey=asym ? '|' + [
      Math.round(asym.browL*100), Math.round(asym.browR*100),
      Math.round(asym.drowsyL*100), Math.round(asym.drowsyR*100),
      Math.round(asym.mouthAngle*550), Math.round(asym.mouthSqueeze*550),
    ].join(':') : '';
    const key=baseKey+asymKey+(closed?'|'+Math.round(closed.stroke*100):'');
    if(key===this.last && closed?.art===this.lastLids) return false;
    this.last=key;
    this.lastLids=closed?.art;
    const c=this.pen;
    c.clearRect(PATCH.x,PATCH.y,PATCH.w,PATCH.h);
    // HD hand-drawn local diff patch (P2-17 / P0-06): already aligned to PATCH
    // (415, 182, 298, 177) with clean face base, eyes/brows/mouth, and foreground fringe.
    if (patchImg) {
      c.drawImage(patchImg, PATCH.x, PATCH.y, PATCH.w, PATCH.h);
      if (p.facePatch === 'P2-17') {
        const blush = Math.max(p.blush, f?.tint ?? 0);
        if (blush > 0.005) patchSoftBlush(c, blush);
      }
      return true;
    }
    // Composite the entire eye at once, so the old and new lashes cannot
    // accumulate opacity separately when the gaze first starts moving.
    const browMag=(1-weight)*(asym ? Math.max(Math.abs(p.brow),Math.abs(asym.browL),Math.abs(asym.browR)) : Math.abs(p.brow));
    const drowsyMag=asym ? Math.max(p.drowsiness??0,asym.drowsyL,asym.drowsyR) : (p.drowsiness??0);
    const eyeBoost=(p.eyeAccent==='surprised' || p.eyeAccent==='sad') ? 1 : 0;
    const amount=ease(Math.max(p.blink*7,Math.hypot(p.gazeX,p.gazeY)*5,browMag*2,drowsyMag*4,Math.abs((f?.iris??1)-1)*12,Math.abs(f?.open??0),eyeBoost));
    for (const e of eyes) eyeBed(c,e);
    // Old actions keep their own lids. Only restore the underlying skin
    // and silver fringe, fading out the open-eye ink as the eyes close.
    const skin=this.patches?.clean;
    const clean=skin && !lids ? ease((p.blink-.46)/.39) : 0;
    if(skin && clean) {
      c.save();c.globalAlpha=clean;
      c.drawImage(skin,PATCH.x,PATCH.y,PATCH.w,PATCH.h);
      c.restore();
    }
    if(!closed && weight<1) for (const e of eyes) {
      const ep=asym
        ? {...p, brow: e.side===1 ? asym.browL : asym.browR, drowsiness: e.side===1 ? asym.drowsyL : asym.drowsyR}
        : p;
      eye(c,this.source,e,ep,lidX,lidY,clean);
    }
    if(lids && weight) {
      c.save();c.globalAlpha=weight;
      c.drawImage(lids,PATCH.x,PATCH.y,PATCH.w,PATCH.h);
      c.restore();
    }
    if(closed) {
      const {art,stroke}=closed;
      const {x,y,w,h}=PATCH;
      // Pivot around the inner canthus. Only the touched outer corner yields
      // by about two drawing pixels. The other eye stays relaxed.
      c.save();
      c.translate(526,277);
      c.rotate(.036*stroke);
      c.drawImage(art,0,0,art.width/2,art.height,x-526,y-277,w/2,h);
      c.restore();
      c.drawImage(art,art.width/2,0,art.width/2,art.height,x+w/2,y,w/2,h);
    }
    if(amount<1) {
      // Idle uses the source eyes, but keep the same shortened tips at
      // rest and in motion. Feather back into the original before the iris.
      const mask=c.createLinearGradient(eyes[0].x,0,eyes[1].x,0);
      const span=eyes[1].x-eyes[0].x;
      const center='rgba(0,0,0,'+amount+')';
      mask.addColorStop(13/span,'#000');mask.addColorStop(23/span,center);
      mask.addColorStop(1-23/span,center);mask.addColorStop(1-13/span,'#000');
      c.save();c.globalCompositeOperation='destination-in';c.fillStyle=mask;
      c.fillRect(PATCH.x,PATCH.y,PATCH.w,PATCH.h);c.restore();
    }
    if(f?.cheekStyle==='softWash')softWashCheeks(c,Math.max(f.tint,p.blush))
    else if(f?.accent?.id===1)shyCheeks(c,p)
    else if(f) cheekColour(c,Math.max(f.tint,p.blush*.7),p.blush)
    else cheeks(c,p.blush+(.045-p.blush)*gentle);
    if(browMag>.025) {
      const style=f?.browStyle??'default';
      c.save();
      for (const s of [1,-1]){
        const b=(1-weight)*(asym ? (s===1 ? asym.browL : asym.browR) : p.brow);
        if(Math.abs(b)<=.025) continue;
        const bx=s===1?464:588, by=s===1?194:188, bw=s===1?66:68, bh=32;
        const eraseAlpha=ease(Math.abs(b)/.30);
        // 1. Erase original Idle-02 brow with bangs-intact clean forehead patch.
        c.save();
        c.beginPath(); c.rect(bx,by,bw,bh); c.clip();
        c.globalAlpha=eraseAlpha*.98;
        c.drawImage(this.browClean,PATCH.x,PATCH.y);
        c.restore();
        // 2. Draw new eyebrow curve in local brow coordinates.
        c.save(); c.translate(s===1?489:628,s===1?211:205);c.scale(s,1);
        c.globalAlpha=ease(Math.abs(b)/.32)*(style==='sad'?.82:.88);
        c.fillStyle=style==='sad'?'#845d66':'#80575f';
        let y0:number, yc:number, y1:number, thick=3.0;
        if(style==='flat'){
          const k=ease(Math.abs(b)/.24);
          y0=2.0*k; yc=-1.6*k; y1=5.4*k; thick=2.6;
        }else if(style==='arch'){
          const k=Math.max(0,b);
          y0=-4.0*k; yc=-12.8*k; y1=4.5-5.2*k; thick=2.8;
        }else if(style==='troubled'){
          const k=Math.max(0,b);
          y0=3.0*k; yc=-2.2*k; y1=5.5-10.5*k; thick=2.7;
        }else if(style==='sad'){
          const k=Math.max(0,b);
          y0=6.2*k; yc=-0.8*k; y1=5.5-14.2*k; thick=2.4;
        }else{
          y0=b>0?b*4.5:0;
          y1=b>0?6-b*14.5:6-b*8;
          yc=-4-b*3.5+y0*.35;
        }
        c.beginPath();c.moveTo(-18,y0);
        c.quadraticCurveTo(8,yc,32,y1);
        c.quadraticCurveTo(7,yc+thick,-18,y0);c.fill();
        c.restore();
        // 3. Re-overlay feathered silver bangs so new brow sits naturally beneath hair.
        c.save();
        c.beginPath(); c.rect(bx,by,bw,bh); c.clip();
        c.globalAlpha=eraseAlpha*.72;
        c.drawImage(this.browBangs,PATCH.x,PATCH.y);
        c.restore();
      }
      c.restore();
    }
    lips(c,p,asym,gentle);
    return true;
  }
}
