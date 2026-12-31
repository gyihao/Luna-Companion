// SPDX-License-Identifier: MPL-2.0
import { PATCH } from '../face'

// RUB-02 / 01. Register just the painted lash bands at Face's native 2x
// resolution. The source image can be released after this one-time crop.
export async function loadRubLids(src:string) {
  const image=new Image()
  image.src=src
  await image.decode()
  if(image.naturalWidth!==2172 || image.naturalHeight!==724)
    throw Error('06 轻阖图层尺寸不符')
  const pic=document.createElement('canvas')
  pic.width=2*PATCH.w
  pic.height=2*PATCH.h
  const c=pic.getContext('2d')!
  c.scale(2,2)
  c.translate(-PATCH.x,-PATCH.y)
  c.imageSmoothingQuality='high'
  c.drawImage(image,220,320,700,130,444,266.4,84,20.2)
  c.drawImage(image,1250,320,700,130,593,259.5,86,21.2)
  return {pic,x:PATCH.x,y:PATCH.y}
}
