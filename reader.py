from io import BytesIO
from PIL import Image, ImageOps
import cv2
import numpy as np

Image.MAX_IMAGE_PIXELS = 25_000_000

def photocheck(isibytes: bytes) -> np.ndarray:
  if not isibytes:
    raise ValueError("File is empty!")
  try:
    pil_img = Image.open(BytesIO(isibytes))
    pil_img = ImageOps.exif_transpose(pil_img)
    if pil_img.mode in ("RGBA", "LA") or (pil_img.mode == "P" and "transparency" in pil_img.info):
      rgba = pil_img.convert("RGBA")
      bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
      img_rgb = np.array(Image.alpha_composite(bg, rgba).convert("RGB"), dtype=np.uint8)
      img_bgr = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR)
      img_gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    elif pil_img.mode == "L":
      img_bgr = None
      img_gray = np.array(pil_img, dtype=np.uint8)
    else:
      img_rgb = np.array(pil_img.convert("RGB"), dtype=np.uint8)
      img_bgr = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR)
      img_gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
  except Exception:
    raise ValueError("File is not a valid image!")

  if img_bgr is not None:
    hsv = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2HSV)
    if float((hsv[:,:,1]>80).mean())>0.25:
      raise ValueError("Photo is not handwrite!")
  if img_gray.std()<6.0:
    raise ValueError("Handwrite is not found!")
  if max(img_gray.shape[:2])>128 and float(np.median(img_gray))<110.0:
    raise ValueError("Please provide a proper handwrite photo")
  return img_gray

def scanny(isibytes: bytes, img_size: int = 48) -> list[np.ndarray]:
  img_gray = photocheck(isibytes)
  h_img, w_img = img_gray.shape
  if max(h_img, w_img) <= 128:
    borders = np.concatenate([img_gray[0,:], img_gray[-1,:], img_gray[:,0], img_gray[:,-1]])
    if np.median(borders)>127:
      img_gray = 255-img_gray
    interp = cv2.INTER_AREA if max(h_img, w_img) > img_size else cv2.INTER_LINEAR
    a = cv2.resize(img_gray, (img_size, img_size), interpolation=interp)
    return [a]

  if max(h_img, w_img)>1000:
    scale = 1000 / max(h_img, w_img)
    img_gray = cv2.resize(img_gray, (max(1,int(w_img * scale)), max(1,int(h_img * scale))), interpolation=cv2.INTER_AREA)
    h_img, w_img = img_gray.shape

  blur = cv2.GaussianBlur(img_gray, (3,3), 0)
  tintmask = cv2.adaptiveThreshold(
      blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 15
  )
  linelen = max(50, int(w_img*0.50))
  lineker = cv2.getStructuringElement(cv2.MORPH_RECT, (linelen, 1))
  linehor = cv2.morphologyEx(tintmask, cv2.MORPH_OPEN, lineker)
  if linehor.any():
    tintmask = cv2.subtract(tintmask, linehor)
  tintratio = float((tintmask > 0).mean())
  if tintratio < 0.0015 or tintratio > 0.30:
    raise ValueError("Photo is not handwrite!")

  num_labels, _, stats, _ = cv2.connectedComponentsWithStats(tintmask, connectivity=8)
  min_h = max(12, int(h_img * 0.05))
  area_img = h_img * w_img

  comp = 0
  boxes = []
  for i in range(1, num_labels):
    x = int(stats[i, cv2.CC_STAT_LEFT])
    y = int(stats[i, cv2.CC_STAT_TOP])
    w = int(stats[i, cv2.CC_STAT_WIDTH])
    h = int(stats[i, cv2.CC_STAT_HEIGHT])
    area_px = int(stats[i, cv2.CC_STAT_AREA])

    if area_px < 15:
      continue

    comp += 1
    if h<min_h and w<min_h:
      continue
    if (h*w)>(area_img*0.65):
      continue
    if (w/max(1,h)) > 5.5:
      continue
    if w>min_h and h>min_h and (area_px/max(1, w*h)) > 0.80:
      continue
    boxes.append((x,y,w,h))
  if comp > 50:
    raise ValueError("Photo is too compact and cannot find handwrite.")
  if not boxes:
    raise ValueError("Handwrite is not detected.")

  boxes.sort(key=lambda b: b[0])
  merged = [list(boxes[0])]
  for x,y,w,h in boxes[1:]:
    px,py,pw,ph = merged[-1]
    overlap_x = min(px+pw, x+w) - max(px,x)
    leny = max(0,max(py,y) - min(py+ph,y+h))
    if overlap_x / max(1, min(pw, w)) > 0.45 and leny <= max(ph, h) * 1.2:
      nx, ny = min(px,x), min(py,y)
      nx2, ny2 = max(px+pw, x+w), max(py+ph, y+h)
      merged[-1] = [nx,ny,nx2-nx,ny2-ny]
    else:
      merged.append([x,y,w,h])

  if len(merged) > 25:
    raise ValueError("Please provide one word photo only.")
  if len(merged) >= 3:
    cys = [y+h/2.0 for _, y, _, h in merged]
    med_h = float(np.median([h for _, _, _, h in merged]))
    if float(np.std(cys)) > max(med_h * 1.1, h_img * 0.25):
      raise ValueError("Please provide one word photo only")

  alist = []
  for x,y,w,h in merged:
    cuts = tintmask[y:y+h, x:x+w]
    e = max(w,h)
    pad = int(e * 0.22)
    canvas = np.zeros((e+2 * pad, e+2 * pad), dtype=np.uint8)
    oy,ox = (canvas.shape[0]-h)//2, (canvas.shape[1]-w)//2
    canvas[oy:oy+h, ox:ox+w] = cuts
    dist = cv2.distanceTransform(canvas, cv2.DIST_L2, 3)
    nonzero = dist[dist > 0]
    if nonzero.size > 0:
      half_stroke = float(np.percentile(nonzero, 75))
      target_half = max(1.5, e * 0.045)
      if half_stroke < target_half:
        diff = min(int(round(target_half - half_stroke)), max(1, int(e * 0.045)))
        k_dilate = cv2.getStructuringElement(
            cv2.MORPH_ELLIPSE, (2 * diff + 1, 2 * diff + 1)
        )
        canvas = cv2.dilate(canvas, k_dilate)

    interp = cv2.INTER_AREA if canvas.shape[0] > img_size else cv2.INTER_LINEAR
    a = cv2.resize(canvas, (img_size, img_size), interpolation=interp)
    if a.max() > 0:
      a = np.clip((a.astype(np.float32) / a.max()) * 255.0, 0, 255).astype(
          np.uint8
      )
    alist.append(a)

  return alist
