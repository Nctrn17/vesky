"""Sur Vast.ai, régression régularisée sur les moments des exemples locaux."""
import numpy as np
import torch

device = 'cuda'
print(torch.cuda.get_device_name())
moments = torch.tensor(np.load('moments.npy'), device=device)
assert moments.shape == (3,65,65)
# Cibles de variation du logit pour positifs faibles, forts, faux positifs présumés.
# Une pénalité sur le changement des poids limite la dérive hors échantillon.
configs = [(p,n,r) for p in (0.,.1,.2) for n in (.25,.5,1.) for r in (.01,.1,1.)]
p,n,r = torch.tensor(configs,device=device,dtype=moments.dtype).T
targets = torch.stack((p,torch.zeros_like(p),-n),1)
gram = moments[:,:64,:64].sum(0)
scale = gram.diag().mean()
eye = torch.eye(64,device=device)
rhs = targets @ moments[:,:64,64]
weights = torch.linalg.solve(gram + r[:,None,None]*scale*eye,rhs.unsqueeze(-1)).squeeze(-1)
assert weights.isfinite().all()
np.savez('deltas.npz',configs=configs,weights=weights.cpu().numpy())
print(len(weights),'ajustements')
