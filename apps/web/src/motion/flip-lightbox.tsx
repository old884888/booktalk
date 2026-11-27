import type { FlipRect } from './flip-geometry'
import { useFlipLightbox } from './use-flip-lightbox'

export interface FigureLightboxProps {
  src: string
  alt: string
  caption?: string | undefined
  /** 被点那张卡片的 rect：起手要和它严丝合缝，差 1px 就能看出来 */
  from: FlipRect
  onClose: () => void
}

/**
 * 图三：卡片当场翻面变成大图。盒子先落到终点尺寸，再用 translate + scale 从卡片「长」出来，
 * 全程只动 transform；关掉时原路飞回卡片，落地后再淡出。
 */
export function FigureLightbox({ src, alt, caption, from, onClose }: FigureLightboxProps) {
  const { boxRef, innerRef, imageRef, backdropRef, settled, onImageLoad, close } = useFlipLightbox(from, onClose)

  return (
    <div className="flip-layer" role="dialog" aria-modal="true" aria-label={caption ?? alt}>
      <button ref={backdropRef} type="button" aria-label="关闭大图" className="flip-backdrop" onClick={close} />
      <div ref={boxRef} className="flip-box">
        <div ref={innerRef} className="flip-inner">
          <div className="flip-face flip-front" aria-hidden>
            <span className="flip-front-label">{caption ?? '插图'}</span>
          </div>
          <div className="flip-face flip-back">
            <img ref={imageRef} src={src} alt={alt} onLoad={onImageLoad} onError={onClose} />
          </div>
        </div>
      </div>
      {caption ? (
        <p className="flip-caption" data-visible={settled}>
          {caption}
        </p>
      ) : null}
    </div>
  )
}
