from pathlib import Path
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

def convblck(in_c: int, out_c: int, pool: nn.Module) -> list[nn.Module]:
  return[
      nn.Conv2d(in_c, out_c, 3, padding=1, bias=False),
      nn.BatchNorm2d(out_c),
      nn.ReLU(inplace=True),
      pool,
  ]

class CNNModule(nn.Module):
  def __init__(self, num_classes: int=3):
    super().__init__()
    self.features = nn.Sequential(
        *convblck(3,32, nn.MaxPool2d(2)),
        *convblck(32, 64, nn.MaxPool2d(2)),
        *convblck(64, 128, nn.MaxPool2d(2)),
        *convblck(128, 256, nn.AdaptiveAvgPool2d((2,2))),
    )
    self.head = nn.Sequential(
        nn.Flatten(),
        nn.Dropout(0.30),
        nn.Linear(256*4, 128),
        nn.ReLU(inplace=True),
        nn.Dropout(0.20),
        nn.Linear(128, num_classes),
    )
  def forward(self, x: torch.Tensor) -> torch.Tensor:
    b, _, h, w = x.shape
    xx = torch.linspace(-1.0, 1.0, w, device=x.device, dtype=x.dtype).view(1,1,1,w).expand(b,1,h,w)
    yy = torch.linspace(-1.0, 1.0, h, device=x.device, dtype=x.dtype).view(1,1,h,1).expand(b,1,h,w)
    return self.head(self.features(torch.cat([x,xx,yy], dim=1)))

def norment(probs: np.ndarray) -> np.ndarray:
  p = np.clip(probs, 1e-12, 1.0)
  return -np.sum(p* np.log(p), axis=-1)/np.log(probs.shape[-1])

def riskdyslexia(
    wordprobs: dict,
    detail: list[dict],
    entropymean: float,
    mimean: float,
    confmean: float,
    entropymax: float = 0.72,
    mimax: float = 0.25,
    confmin: float = 0.55,
) -> dict:
    p_rev = float(wordprobs.get("reversal", 0.0))
    p_cor = float(wordprobs.get("corrected", 0.0))
    score = min(1.0, p_rev + (0.35 * p_cor))
    percent = round(score * 100.0, 1)
    total = max(1, len(detail))
    ratiorev = sum(1 for h in detail if h["prediction"] == "reversal") / total

    if entropymean > entropymax or mimean > mimax or confmean < confmin:
      category = "uncertain"
      label = "please try again"
    elif score > 0.50:
      category = "high"
      label = "high risk of dyslexia"
    else:
      category = "low"
      label = "low risk of dyslexia"
    return {
        "category": category,
        "label": label,
        "risk_score": round(score, 4),
        "score_risk_percentage": percent,
        "ratio_letter_reversal": round(ratiorev, 4),
    }

class predictor:
  def __init__(self, model_path: str | Path = "DIVAmodel5.pt", device: str | None = None):
    path = Path(model_path)
    if not path.exists():
      raise FileNotFoundError(f"Model file not found: {path}")

    self.device = torch.device(device if device else ("cuda" if torch.cuda.is_available() else "cpu"))
    packet = torch.load(path, map_location=self.device, weights_only=False)
    self.arch = str(packet.get("arch", "CNNModule"))
    self.class_names = list(packet["class_names"])
    self.img_size = int(packet["img_size"])
    self.train_mean = float(packet.get("train_mean", 0.0))
    self.train_std = float(packet.get("train_std", 1.0))
    self.temperature = float(packet.get("temperature", 1.0))
    raw_states = packet["model_state_dicts"]
    state_list = raw_states if isinstance(raw_states, list) else [raw_states]
    self.models: list[CNNModule] = []
    for state_dict in state_list:
      m = CNNModule(num_classes=len(self.class_names)).to(self.device)
      m.load_state_dict(state_dict)
      m.eval()
      self.models.append(m)

    dummy = torch.zeros((1,1,self.img_size, self.img_size),device=self.device)
    with torch.inference_mode():
      for m in self.models:
        _ = m(dummy)

  def predict(self, alplist: list[np.ndarray]) -> dict:
    if not alplist:
      raise ValueError("Handwrite is not detected.")
    total = len(alplist)
    batch_np = np.array(alplist, dtype=np.float32)[:, None, :,:]/255.0
    batch_np = (batch_np - self.train_mean)/self.train_std
    tensor = torch.from_numpy(batch_np).to(self.device)

    probslistmem = []
    with torch.inference_mode():
      for m in self.models:
        logits = m(tensor)
        probs = F.softmax(logits/self.temperature, dim=-1).cpu().numpy()
        probslistmem.append(probs)

    probs_members = np.stack(probslistmem, axis=0)
    probs_per_alpha = probs_members.mean(axis=0)
    conf_per_alpha = probs_per_alpha.max(axis=1)
    entropy_per_alpha = norment(probs_per_alpha)
    entropy_member = norment(probs_members).mean(axis=0)
    mialpha = np.clip(entropy_per_alpha - entropy_member, 0.0, 1.0)
    stdperalpha = probs_members.std(axis=0).mean(axis=1)
    confmean = float(conf_per_alpha.mean())
    entropymean = float(entropy_per_alpha.mean())
    mimean = float(mialpha.mean())
    stdmean = float(stdperalpha.mean())
    probsalphaarr = probs_per_alpha.mean(axis=0)
    probsa = {
        name: round(float(val), 4)
        for name, val in zip(self.class_names, probsalphaarr)
    }
    dompred = self.class_names[int(np.argmax(probsalphaarr))]

    adetail = []
    for i in range(total):
      pred = self.class_names[int(np.argmax(probs_per_alpha[i]))]
      adetail.append({
          "letter_index": i+1,
          "prediction": pred,
          "confidence": round(float(conf_per_alpha[i]), 4),
          "probability": {
              name: round(float(val), 4)
              for name, val in zip(self.class_names, probs_per_alpha[i])
          },
          "entropy": round(float(entropy_per_alpha[i]), 4),
          "uncertainty": round(float(stdperalpha[i]), 4),
      })

    risk = riskdyslexia(
        wordprobs=probsa,
        detail=adetail,
        entropymean=entropymean,
        mimean=mimean,
        confmean=confmean,
    )

    return{
        "letter_count": total,
        "dominant_prediction": dompred,
        "word_probability": probsa,
        "risk": risk,
        "uncertainty": {
            "mean_confidence": round(confmean, 4),
            "entropy": round(entropymean, 4),
            "epistemic_mi": round(mimean, 4),
            "std_ensemble": round(stdmean, 4),
        },
        "detail_per_letter": adetail,
    }
