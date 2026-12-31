// SPDX-License-Identifier: MPL-2.0
import { canvas, type Art, type Pen, type Tile } from './layers'
import { ease, type Gesture } from './motion'

type View = 'read' | 'write' | 'raised'
// Coordinates in each original head crop, from the outer lash to the inner
// corner. The signed width mirrors the local blink without mirroring the art.
type Lid = [x: number, y: number, innerX: number, innerY: number, depth: number, mask: string]
const lids: Record<View, Lid[]> = {
  read: [
    [98,149,145,154,16, 'M97 149L108 146 Q129 146 144 150 L147 157 Q143 171 126 171 Q107 168 97 149Z'],
    [224,142,177,152,18, 'M224 141L215 139 Q192 140 179 147 L175 156 Q184 169 201 166 Q216 162 224 141Z'],
  ],
  write: [
    [77,165,118,167,15, 'M76 165L80 159 Q97 159 115 161 L120 170 Q113 183 99 182 Q84 178 76 165Z'],
    [200,153,149,162,18, 'M201 153 L191 150 Q164 155 151 160 L148 170 Q156 178 173 177 Q192 174 201 153Z'],
  ],
  raised: [
    [77,148,133,151,19, 'M76 150 Q89 137 109 136 125 136 132 148 L129 154 Q125 169 109 169 Q90 167 76 150Z'],
    [220,132,166,144,22, 'M221 132 Q202 123 190 125 Q169 128 163 147 Q166 156 184 159 Q203 162 212 143Z'],
  ],
}

function headLayer(head: Tile, eyes?: Tile) {
  const { width, height } = head.image
  if (!eyes) return { ...head, bitmap: head.image, width, height }
  const ctx = canvas(width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(head.image, 0, 0)
  ctx.drawImage(eyes.image, eyes.x / 3, eyes.y / 3, eyes.image.width / 3, eyes.image.height / 3)
  return { ...head, bitmap: ctx.canvas, width, height }
}

export function readingPainter(art: Art) {
  const heads = {
    read: headLayer(art.plates['read-head'], art.eyes.read),
    write: headLayer(art.plates['write-head'], art.eyes.write),
    raised: headLayer(art.plates.raised),
  }
  const iris = new Path2D('M8 5 Q24 3 43 5 Q47 15 34 18 Q15 20 8 5')
  return (c: Pen, kind: 'read' | 'write', m: Gesture) => {
    const key = m.raised ? 'raised' : kind
    const head = heads[key]
    const scan = (kind === 'read' ? 1.16 - 2.32 * m.scan : 0) + m.gx
    const gy = m.gy
    const close = m.close
    c.save()
    c.translate(head.x, head.y)
    const paint = (dx = 0, dy = 0) => c.drawImage(head.bitmap, dx, dy, head.width, head.height)
    paint()
    const origin = c.getTransform()
    for (const [x,y,end,b,h,mask] of lids[key]) {
      if (m.flush) {
        c.save()
        c.translate((x + end) * .5, Math.max(y, b) + h + 14)
        c.scale(1, .52)
        const blush = c.createRadialGradient(0, 0, 1, 0, 0, 18)
        blush.addColorStop(0, '#de777e')
        blush.addColorStop(1, '#de777e00')
        c.globalAlpha *= Math.min(1, m.flush)
        c.fillStyle = blush
        c.fillRect(-19, -19, 38, 38)
        c.restore()
      }
      const w = end - x
      const local = () => c.transform(w / 50, (b-y) / 50, 0, h / 20, x, y)
      if ((scan || gy) && close < .6) {
        c.save()
        local()
        c.clip(iris)
        c.setTransform(origin)
        paint(scan * (1-close), gy * (1-close))
        c.restore()
      }
      if (close < .006) continue
      c.save()
      const skin = c.createLinearGradient(0, Math.min(y,b)-6, 0, Math.max(y,b)+h)
      skin.addColorStop(0, '#ffe4da')
      skin.addColorStop(.3, '#ffebe2')
      skin.addColorStop(1, '#fff1e9')
      c.globalAlpha *= ease(close, .002, .21)
      c.fillStyle = skin
      c.fill(new Path2D(mask))
      local()
      c.strokeStyle = 'rgba(175,91,91,.24)'
      c.lineWidth = .8
      c.beginPath()
      c.moveTo(8,1)
      c.quadraticCurveTo(25,-2,40,1)
      c.stroke()
      const up = key === 'raised' ? -13 : -2.5
      const happy = m.smile ? ease(close, .45, .92) : 0
      const a = 9*close + 2.2*happy, mid = 18.3*close + up*(1-close) - 9.5*happy, r = 1+10*close + 2.2*happy
      if (close < .84) {
        const part = new Path2D()
        part.moveTo(5,a+1)
        part.bezierCurveTo(19,mid+1,39,mid+1,46,r)
        part.quadraticCurveTo(40,21-3*close,24,20-4*close)
        part.quadraticCurveTo(14,20-4*close,5,a+1)
        c.save()
        c.globalAlpha *= 1-ease(close,.56,.84)
        c.clip(part)
        c.setTransform(origin)
        paint()
        c.restore()
      }
      c.fillStyle = '#683042'
      const lid = new Path2D()
      lid.moveTo(-.5,a)
      lid.bezierCurveTo(13,mid-1.8,34,mid-1.9,49,r)
      lid.bezierCurveTo(34,mid+3.4,14,mid+4.4,4,a+2.4)
      lid.lineTo(.4,a+3)
      lid.lineTo(2,a+1.5)
      lid.closePath()
      c.fill(lid)
      c.restore()
    }
    c.restore()
  }
}
