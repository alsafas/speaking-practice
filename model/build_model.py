"""Builds the two small ONNX graph files used by the app.

The graphs hold only the wiring of Whisper tiny. The weights are NOT copied:
each one points at its byte position inside the public model.safetensors file.
Usage: python build_model.py model.safetensors output_folder
(model.safetensors can also be just the first part of the file: only its header is read.)
"""
import json, struct, sys
import numpy as np, onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

src, outdir = sys.argv[1:3]
with open(src, "rb") as f:
    n = struct.unpack("<Q", f.read(8))[0]
    header = json.loads(f.read(n))
BASE = 8 + n
VOCAB, D = header['model.decoder.embed_tokens.weight']['shape']
LAYERS = 1 + max(int(k.split('.')[3]) for k in header if k.startswith('model.decoder.layers'))
HEAD_D = 64
HEADS = D // HEAD_D
# Attention heads that follow the audio, published by OpenAI for each model.
ALIGN = {4: [(2, 2), (3, 0), (3, 2), (3, 3), (3, 4), (3, 5)],            # tiny
         6: [(3, 3), (4, 7), (5, 1), (5, 5), (5, 7)]}[LAYERS]           # base.en

class G:
    """Tiny helper for writing ONNX graphs."""
    def __init__(s): s.nodes, s.init, s.k, s.seen = [], [], 0, set()
    def op(s, kind, *ins, outs=1, **a):
        s.k += 1; o = [f"{kind}_{s.k}_{i}" for i in range(outs)]
        s.nodes.append(h.make_node(kind, list(ins), o, **a)); return o[0] if outs == 1 else o
    def const(s, v, dt=np.int64):
        s.k += 1; name = f"c{s.k}"; s.init.append(nh.from_array(np.array(v, dtype=dt), name)); return name
    def w(s, name):  # weight stored in the public safetensors file
        if name not in s.seen:
            s.seen.add(name); e = header[name]; assert e["dtype"] == "F32", e
            t = T(name=name, data_type=T.FLOAT, dims=e["shape"], data_location=T.EXTERNAL)
            a, b = e["data_offsets"]
            for k, v in (("location", "model.safetensors"), ("offset", BASE + a), ("length", b - a)):
                x = t.external_data.add(); x.key, x.value = k, str(v)
            s.init.append(t)
        return name
    def lin(s, x, p, bias=True):
        y = s.op("MatMul", x, s.op("Transpose", s.w(p + ".weight"), perm=[1, 0]))
        return s.op("Add", y, s.w(p + ".bias")) if bias else y
    def ln(s, x, p): return s.op("LayerNormalization", x, s.w(p + ".weight"), s.w(p + ".bias"), axis=-1, epsilon=1e-5)
    def split(s, x): return s.op("Transpose", s.op("Reshape", x, s.const([1, -1, HEADS, HEAD_D])), perm=[0, 2, 1, 3])
    def attend(s, q, k, v, mask=None):
        a = s.op("MatMul", q, s.op("Transpose", k, perm=[0, 1, 3, 2]))
        a = s.op("Mul", a, s.const(HEAD_D ** -0.5, np.float32))
        if mask: a = s.op("Add", a, mask)
        a = s.op("Softmax", a, axis=-1)
        y = s.op("Reshape", s.op("Transpose", s.op("MatMul", a, v), perm=[0, 2, 1, 3]), s.const([1, -1, D]))
        return y, a
    def mlp(s, x, p):
        y = s.lin(s.ln(x, p + ".final_layer_norm"), p + ".fc1")
        # GELU written with Erf so every runtime supports it
        e = s.op("Erf", s.op("Mul", y, s.const(2 ** -0.5, np.float32)))
        y = s.op("Mul", s.op("Mul", y, s.op("Add", e, s.const(1, np.float32))), s.const(.5, np.float32))
        return s.op("Add", x, s.lin(y, p + ".fc2"))
    def gelu(s, y):
        e = s.op("Erf", s.op("Mul", y, s.const(2 ** -0.5, np.float32)))
        return s.op("Mul", s.op("Mul", y, s.op("Add", e, s.const(1, np.float32))), s.const(.5, np.float32))
    def save(s, name, ins, outs):
        g = h.make_graph(s.nodes, name, ins, outs, s.init)
        m = h.make_model(g, opset_imports=[h.make_opsetid("", 17)], ir_version=8)
        open(f"{outdir}/{name}.onnx", "wb").write(m.SerializeToString())

def mel_filters():
    """Slaney mel filterbank, the same one Whisper uses (80 bands, 16 kHz, 400-point FFT)."""
    f2m = lambda f: np.where(f < 1000, f * 3 / 200, 15 + np.log(np.maximum(f, 1e-9) / 1000) / (np.log(6.4) / 27))
    m2f = lambda m: np.where(m < 15, m * 200 / 3, 1000 * np.exp(np.log(6.4) / 27 * (m - 15)))
    pts = m2f(np.linspace(f2m(np.array(0.)), f2m(np.array(8000.)), 82)); fr = np.linspace(0, 8000, 201)
    up = (fr[None] - pts[:-2, None]) / (pts[1:-1] - pts[:-2])[:, None]
    dn = (pts[2:, None] - fr[None]) / (pts[2:] - pts[1:-1])[:, None]
    return (np.maximum(0, np.minimum(up, dn)) * (2 / (pts[2:] - pts[:-2]))[:, None]).astype(np.float32)

vi = lambda n, t, s: h.make_tensor_value_info(n, t, s)

# ---------- encoder: raw audio (30 s) -> cross-attention keys and values ----------
g = G()
t = np.arange(400); win = .5 - .5 * np.cos(2 * np.pi * t / 400)
ang = 2 * np.pi * np.arange(201)[:, None] * t[None] / 400
kern = np.concatenate([np.cos(ang) * win, np.sin(ang) * win])[:, None].astype(np.float32)
x = g.op("Pad", "audio", g.const([0, 0, 200, 0, 0, 200]), mode="reflect")
x = g.op("Conv", x, g.const(kern, np.float32), strides=[160])
re, im = g.op("Split", g.op("Mul", x, x), g.const([201, 201]), outs=2, axis=1)
p = g.op("Slice", g.op("Add", re, im), g.const([0]), g.const([3000]), g.const([2]))
x = g.op("MatMul", g.const(mel_filters()[None], np.float32), p)
x = g.op("Div", g.op("Log", g.op("Max", x, g.const(1e-10, np.float32))), g.const(np.log(10), np.float32))
x = g.op("Max", x, g.op("Sub", g.op("ReduceMax", x, keepdims=1), g.const(8, np.float32)))
x = g.op("Div", g.op("Add", x, g.const(4, np.float32)), g.const(4, np.float32))
E = "model.encoder."
for c, st in (("conv1", 1), ("conv2", 2)):
    x = g.gelu(g.op("Conv", x, g.w(E + c + ".weight"), g.w(E + c + ".bias"), pads=[1, 1], strides=[st]))
x = g.op("Add", g.op("Transpose", x, perm=[0, 2, 1]), g.w(E + "embed_positions.weight"))
for i in range(LAYERS):
    q = f"{E}layers.{i}"; y = g.ln(x, q + ".self_attn_layer_norm"); a = q + ".self_attn."
    y, _ = g.attend(g.split(g.lin(y, a + "q_proj")), g.split(g.lin(y, a + "k_proj", False)), g.split(g.lin(y, a + "v_proj")))
    x = g.mlp(g.op("Add", x, g.lin(y, a + "out_proj")), q)
x = g.ln(x, E + "layer_norm")
ks, vs = [], []
for i in range(LAYERS):
    a = f"model.decoder.layers.{i}.encoder_attn."
    ks.append(g.split(g.lin(x, a + "k_proj", False))); vs.append(g.split(g.lin(x, a + "v_proj")))
g.nodes += [h.make_node("Concat", ks, ["cross_k"], axis=0), h.make_node("Concat", vs, ["cross_v"], axis=0)]
C = [LAYERS, HEADS, 1500, HEAD_D]
g.save("encoder", [vi("audio", T.FLOAT, [1, 1, 480000])], [vi("cross_k", T.FLOAT, C), vi("cross_v", T.FLOAT, C)])

# ---------- decoder: next-word scores, with a cache of earlier words ----------
g = G(); P = "model.decoder."
past = g.op("Gather", g.op("Shape", "past_k"), g.const([2]))
nt = g.op("Gather", g.op("Shape", "tokens"), g.const([1])); end = g.op("Add", past, nt)
x = g.op("Add", g.op("Gather", g.w(P + "embed_tokens.weight"), "tokens"),
         g.op("Slice", g.w(P + "embed_positions.weight"), past, end, g.const([0])))
tri = g.const(np.triu(np.full((448, 448), -1e9, np.float32), 1), np.float32)
mask = g.op("Slice", g.op("Slice", tri, past, end, g.const([0])), g.const([0]), end, g.const([1]))
nk, nv, att = [], [], {}
pick = lambda t, i: g.op("Slice", t, g.const([i]), g.const([i + 1]), g.const([0]))
for i in range(LAYERS):
    q = f"{P}layers.{i}"; y = g.ln(x, q + ".self_attn_layer_norm"); a = q + ".self_attn."
    k = g.op("Concat", pick("past_k", i), g.split(g.lin(y, a + "k_proj", False)), axis=2)
    v = g.op("Concat", pick("past_v", i), g.split(g.lin(y, a + "v_proj")), axis=2)
    nk.append(k); nv.append(v)
    y, _ = g.attend(g.split(g.lin(y, a + "q_proj")), k, v, mask)
    x = g.op("Add", x, g.lin(y, a + "out_proj"))
    y = g.ln(x, q + ".encoder_attn_layer_norm"); a = q + ".encoder_attn."
    y, att[i] = g.attend(g.split(g.lin(y, a + "q_proj")), pick("cross_k", i), pick("cross_v", i))
    x = g.mlp(g.op("Add", x, g.lin(y, a + "out_proj")), q)
x = g.ln(g.op("Slice", x, g.const([-1]), g.const([2 ** 31]), g.const([1])), P + "layer_norm")
lg = g.op("MatMul", x, g.op("Transpose", g.w(P + "embed_tokens.weight"), perm=[1, 0]))
hs = [g.op("Slice", att[l], g.const([k]), g.const([k + 1]), g.const([1])) for l, k in ALIGN]
g.nodes += [h.make_node("Reshape", [lg, g.const([VOCAB])], ["logits"]),
            h.make_node("Concat", nk, ["new_k"], axis=0), h.make_node("Concat", nv, ["new_v"], axis=0),
            h.make_node("Concat", hs, ["attention"], axis=1)]
K = [LAYERS, HEADS, "past", HEAD_D]; N = [LAYERS, HEADS, "total", HEAD_D]
g.save("decoder", [vi("tokens", T.INT64, [1, "n"]), vi("past_k", T.FLOAT, K), vi("past_v", T.FLOAT, K), vi("cross_k", T.FLOAT, C), vi("cross_v", T.FLOAT, C)],
       [vi("logits", T.FLOAT, [VOCAB]), vi("new_k", T.FLOAT, N), vi("new_v", T.FLOAT, N), vi("attention", T.FLOAT, [1, len(ALIGN), "n", 1500])])
