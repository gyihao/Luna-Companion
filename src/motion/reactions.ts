// SPDX-License-Identifier: MPL-2.0
import { bookExpression, durations, responseTime, shade } from './reactions/acting'
import type { ReactionVariant } from './reactions/variants'
import { closingBlink, gestureClock, type HoldClock, type Source, type Speech } from './reactions/timing'
import type { DesktopSource, Moment } from './daily'
import { decode, loadCels, type ReactionSheet } from './reactions/performance'
import { createStage } from './reactions/stage'
import type { Portrait, StandingLayer, Zone } from './portrait'
import { bodyZone } from './touch-zones'
import type { Reading } from './reading'
import type { Pose } from './behavior'
import type { ExpressionPatches } from './expressions'
import { FocusPerformance } from './focus-gesture'
import { TeaBreak } from './tea-break'
import { loadTea } from './tea'
import type { BehaviorScheduler } from './behavior-scheduler'

import type { FocusGesture } from '../shared/focus-timer'
import { listen, laugh, puzzled, remind, type ReactionId } from '../shared/reaction-cues'
import type { MoodId } from '../shared/types'
export type { ReactionId } from '../shared/reaction-cues'
type LocalCue = Moment|DesktopSource
type Cue = {
  token:number
  id:ReactionId
  source:Source
  timing?:HoldClock
  paintedAt?:number
  mood?:MoodId
  variant?:ReactionVariant
  mode:'reading'|'gesture'
  lower?:StandingLayer
  issued:number
  ready:boolean
  elapsed:number
  lastU:number
  enteringBlink?:number
}
type Sample = { state:string; expression?:Pose }

// The player only sees a short-lived cue. A response never owns the job,
// pointer or window and must not reappear after a later action cancels it.
export function reactionPlayer(canvas:HTMLCanvasElement,portrait:Portrait,reading:Reading,
                               sheet:ReactionSheet,patches?:ExpressionPatches,now=()=>performance.now(),
                               scheduler?:BehaviorScheduler,canBorrow=()=>reading.canPausePage){
  let current:Cue|undefined
  let settling:number|undefined
  const focus=new FocusPerformance()
  let cueSeq=0
  let subtle:{mood:MoodId;elapsed:number;lower?:StandingLayer}|undefined
  let bare:Promise<HTMLImageElement>|undefined
  let arms=loadCels(sheet)
  let stage:ReturnType<typeof createStage>|undefined
  let eviction:ReturnType<typeof setTimeout>|undefined
  let center:{cx:number;cy:number}|undefined
  const pixel=document.createElement('canvas')
  pixel.width=pixel.height=1
  const probe=pixel.getContext('2d',{willReadFrequently:true})!

  function release(){
    clearTimeout(eviction)
    stage?.dispose()
    stage=bare=undefined
    arms=loadCels(sheet)
  }
  function loadBare(){
    if(bare)return bare
    const pending=bare=decode(sheet,'bare')
    // A cancelled load can fail after another cue has taken the stage.
    // Never leave a rejected promise in the shared body cache.
    pending.catch(()=>{if(bare===pending)bare=undefined})
    return pending
  }
  function hideStage(){
    center=undefined
    if(stage?.canvas.isConnected){
      stage.canvas.remove()
      canvas.style.opacity=''
    }
    clearTimeout(eviction)
    eviction=setTimeout(release,45_000)
  }
  function stageFor(image:HTMLImageElement,lower:StandingLayer|undefined,id:string){
    if(stage && stage.lower!==lower){
      stage.dispose()
      stage=undefined
    }
    stage??=createStage(image,sheet,lower,portrait.software,patches,()=>portrait.music)
    const overlay=stage.canvas
    if(!overlay.isConnected || overlay.dataset.gesture!==id){
      overlay.setAttribute('aria-hidden','true')
      overlay.dataset.gesture=id
      Object.assign(overlay.style,{position:'absolute',pointerEvents:'none',
        left:'50%',transform:'translateX(-50%)',top:'0',height:'100%',width:canvas.style.width})
    }
    return stage
  }
  function show(frame:{cx:number;cy:number;state:string}){
    center=frame
    if(!stage!.canvas.isConnected){
      canvas.after(stage!.canvas)
      canvas.style.opacity='0'
    }
    return frame.state
  }
  const tiles=sheet.tea
  const tea=tiles && scheduler ? new TeaBreak(scheduler,{
    prepare(){
      clearTimeout(eviction)
      return Promise.all([loadBare(),loadTea(tiles)])
    },
    draw([image,layers],seconds,blink,hold){
      return show(stageFor(image,portrait.lowerPlate,'tea').drawTea(layers,seconds,blink,reading.borrowing,hold))
    },
    hide(failed){
      hideStage()
      if(failed)release()
    },
  }):undefined
  function stop(interrupted=true,keepFrame=false){
    settling=undefined
    tea?.interrupt()
    subtle=undefined
    if(!current)return focus.end(interrupted)
    current=undefined
    if(!keepFrame)hideStage()
    delete canvas.dataset.reaction
    delete canvas.dataset.reactionMode
    delete canvas.dataset.reactionSource
    delete canvas.dataset.reactionVariant
    focus.end(interrupted)
  }
  async function prepare(cue:Cue){
    try{
      const [image]=await Promise.all([loadBare(),arms.ready(cue.id)])
      if(current!==cue)return
      stageFor(image,cue.lower,String(cue.id))
      cue.ready=true
    }catch{
      // A missing optional drawing must leave the normal actor visible.
      if(current===cue){stop();release()}
    }
  }
  // An explicit 'none' suppresses the default success smile too. Leave
  // ongoing work untouched. A small facial response never needs a new cel.
  function quiet(mood:MoodId){
    stop()
    if(reading.handoffChat()==='gesture' && mood!=='idle'){
      subtle={mood,elapsed:0,lower:portrait.lowerPlate}
    }
  }
  function expression(dt:number,blocked:boolean,p:Pose){
    if(focus.active){
      if(blocked)stop()
      else focus.nod(p,now())
      return
    }
    if(!subtle)return
    if(blocked || subtle.lower!==portrait.lowerPlate || reading.snapshot().phase==='working'){
      subtle=undefined
      return
    }
    if(p.holding)return
    subtle.elapsed+=dt
    if(subtle.elapsed>=1.8){subtle=undefined;return}
    shade(p,subtle.mood,subtle.elapsed/1.8)
  }
  function begin(id:ReactionId,mode:Cue['mode'],source:Cue['source'],mood?:MoodId,variant?:ReactionVariant){
    settling=undefined
    if(tea?.active)tea.interrupt()
    if(mode==='reading' && source!=='waiting' && canBorrow() && reading.borrowHands())
      mode='gesture'
    clearTimeout(eviction)
    current={token:++cueSeq,id,mood,variant,mode,source,issued:now(),lower:portrait.lowerPlate,ready:false,elapsed:0,lastU:0}
    if(mode==='gesture')void prepare(current)
  }
  function start(id:ReactionId,mood?:MoodId,variant?:ReactionVariant){
    stop()
    const mode=reading.handoffChat()
    if(mode)begin(id,mode,'chat',mood,variant)
  }
  function manual(id:ReactionId,variant?:ReactionVariant){
    // Keep only the last painted pixels until the replacement can draw.
    // Retire the previous cue, including its speech/effects token, now.
    const keepFrame=current?.mode==='gesture' && current.lower===portrait.lowerPlate &&
      !!stage?.canvas.isConnected && (reading.snapshot().phase!=='working' || canBorrow())
    stop(true,keepFrame)
    // A protected task keeps its current sheet. A stable page can lend both hands.
    begin(id,reading.snapshot().phase==='working'?'reading':'gesture','manual',undefined,variant)
  }
  function daily(id:ReactionId,reason:LocalCue,variant?:ReactionVariant){
    // Never consume a successful chat handoff or switch a task's phase.
    if(current || subtle || focus.active)return
    const {phase,holding}=reading.snapshot()
    if(reason==='waiting' || canBorrow()){
      if(phase==='working' && (holding || reading.handsFree))begin(id,'reading',reason,undefined,variant)
    }else if(phase==='idle' && !holding)begin(id,'gesture',reason,undefined,variant)
  }
  function entertainment(id?:ReactionId){
    if(id===undefined){
      if(current?.source==='entertainment')stop()
      return false
    }
    if(current || subtle || focus.active || tea?.active)return false
    if(reading.snapshot().phase!=='idle' && !(canBorrow() && reading.borrowHands()))return false
    begin(id,'gesture','entertainment')
    return true
  }
  function setFocus(event:FocusGesture|null){
    if(!event){if(focus.active)stop();return}
    if(current || subtle || focus.active)return event.end(true)
    if(tea?.active)tea.interrupt()
    const id=focus.begin(event,now())
    if(id!==undefined)begin(id,reading.canPausePage?'reading':'gesture','focus')
  }
  function stopDaily(blocked:boolean,waiting:boolean){
    if(focus.active && blocked)return stop()
    if(current && current.source!=='chat' && current.source!=='manual' &&
        (blocked || (current.source==='waiting' && !waiting)))stop()
  }
  function stopDesktop(source?:DesktopSource){
    if((current?.source==='media' || current?.source==='scene') && (!source || current.source===source))stop()
  }
  function step(dt:number,blocked:boolean,blink=0,speech?:Speech):Sample|undefined{
    const cue=current
    if(!cue)return
    const {id,mode,lower}=cue
    const work=reading.snapshot()
    const started=canvas.dataset.reaction!==undefined
    // Bound delays before the first visible frame separately from the
    // longer gesture clock. A stalled renderer must never strand a loan.
    const expired=cue.paintedAt===undefined ? now()-cue.issued>(cue.source==='manual'?6000:1900) :
      now()-cue.paintedAt>13000
    if(blocked || lower!==portrait.lowerPlate ||
      (mode==='reading' ? work.phase!=='working' : work.phase==='working' && !reading.borrowing) ||
      expired){
      stop()
      return
    }
    // Draw the new silhouette on the exact frame the book disappears. Do
    // not show the old clasped wrists between the book and the raised hand.
    if(mode==='gesture' && !cue.ready)return stage?.canvas.isConnected ? {state:'切换神情'} : undefined
    if(mode==='gesture' ? work.holding : !work.holding)return
    if(started)cue.elapsed+=dt
    else {
      cue.paintedAt=now()
      if(mode==='gesture')cue.timing=gestureClock(id,cue.source,cue.variant)
    }
    const linger=cue.source==='chat' || cue.source==='pat' || cue.source==='rub'
    const sample=cue.timing?.sample(cue.elapsed,speech)
    const u=sample ? sample.clock/durations[id] : responseTime(id,cue.elapsed,linger)
    cue.lastU=u
    if(u>=1){
      stop(false)
      if(mode==='gesture' && !reading.borrowing && !cue.variant)settling=0
      return
    }
    if(!started){
      canvas.dataset.reaction=String(id)
      canvas.dataset.reactionMode=mode
      canvas.dataset.reactionSource=cue.source
      if(cue.variant)canvas.dataset.reactionVariant=cue.variant
    }
    if(mode==='reading'){
      // Let Reading lift the pen and interpolate from the actual page gaze.
      const expression=bookExpression(id,u,!!portrait.drop,cue.source==='waiting',cue.mood,cue.variant)
      if(cue.source==='focus')expression.state=id===remind?'停笔提醒':'停笔轻笑'
      if(cue.source==='scene' || cue.source==='media')
        expression.state=id===listen?'侧耳倾听':id===laugh?'停笔轻笑':id===puzzled?'抬眸思索':'从容抬眸'
      return {state:expression.state,expression}
    }
    try{
      cue.enteringBlink??=blink
      const open=Math.max(0,1-cue.elapsed/.18)
      const close=reading.borrowing && work.phase==='working' ? Math.max(0,1-(1-u)*durations[id]/.1) : 0
      const lid=Math.max(cue.variant?0:closingBlink((1-u)*durations[id]),cue.enteringBlink*open*open*(3-2*open),close*close*(3-2*close))
      return {state:show(stage!.draw(arms.cels,id,u,lid,cue.mood,cue.variant,sample?.hold))}
    }catch{
      stop()
      release()
      return
    }
  }
  function hit(x:number,y:number):{zone:Zone;side:number}|undefined{
    if(!center || !stage?.canvas.isConnected)return
    const {cx,cy}=center
    const side=x<cx?-1:1
    const image=stage.canvas
    if(x<0 || y<0 || x>=image.width || y>=image.height)return {zone:'empty',side}
    probe.clearRect(0,0,1,1)
    probe.drawImage(image,Math.floor(x),Math.floor(y),1,1,0,0,1,1)
    if(probe.getImageData(0,0,1,1).data[3]<48)return {zone:'empty',side}
    if(y>cy-61 && ((x-cx)/114)**2+((y-cy)/94)**2<1)return {zone:'cheek',side}
    if(y<cy+68 && x>cx-255 && x<cx+253)return {zone:'head',side}
    return {zone:bodyZone(x,y,portrait.drop,current?'gesture':'rest'),side}
  }
  return {
    start,stop,hit,quiet,expression,manual,daily,stopDaily,stopDesktop,setFocus,tea,entertainment,
    settle(p:Pose,dt:number,blocked:boolean){
      if(settling===undefined)return
      if(blocked || p.holding || current || settling>=.364){settling=undefined;return}
      const t=settling
      const smooth=(x:number)=>{x=Math.max(0,Math.min(x,1));return x*x*(3-2*x)}
      const dip=1-smooth(t/.161)-.23*smooth((t-.087)/.114)*smooth((.364-t)/.162)
      p.blink=Math.max(p.blink,closingBlink(-t))
      p.nod+=.385*dip
      p.breath-=.46*dip
      settling+=dt
    },
    get entertaining(){ return current?.source==='entertainment' },
    afterDraw(){ focus.afterDraw(current?.mode==='reading' ? canvas.dataset.reactionMode==='reading' : !!stage?.canvas.isConnected) },
    get focusActive(){ return focus.active },
    get active(){ return !!(current || subtle || focus.active) },
    get activeId(){ return current?.mode==='gesture' && canvas.dataset.reaction!==undefined ? current.id : undefined },
    get activeCue(){ return current && canvas.dataset.reaction!==undefined ? { token: current.token, id: current.id, source: current.source,
      variant: current.variant, u: current.lastU, mode: current.mode } : undefined },
    get usesHands(){ return current?.mode==='gesture' },
    get loadingGesture(){ return current?.mode==='gesture' && !current.ready },
    get manualActive(){ return current?.source==='manual' },
    // The pen must stop before Reading advances. The free hands must wait
    // until after it decides whether this frame still contains a book.
    withBook:(dt:number,blocked:boolean)=>current?.mode==='reading'?step(dt,blocked)?.expression:undefined,
    gesture:(dt:number,blocked:boolean,blink:number,speech?:Speech)=>current?.mode==='gesture'?step(dt,blocked,blink,speech)?.state:undefined,
    dispose(){stop();release()},
  }
}
