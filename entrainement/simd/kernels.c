// Prototype local SIMD, tenseurs HWC, flottants 32 bits.
#include <wasm_simd128.h>
typedef float V __attribute__((vector_size(16), aligned(4)));
#define MAX(a, b) ((V)wasm_f32x4_max((v128_t)(a), (v128_t)(b)))
#define ACT(a) (relu ? MAX((a), ((V){0})) : (a))
#define R(i) _Pragma("clang loop unroll(full)") for (int i = 0; i < 4; i++)

#define T(i) _Pragma("clang loop unroll(full)") for (int i = 0; i < 2; i++)
static void point(float *restrict x, float *restrict y, float *restrict w,
                  float *bias, int n, int c, int d, int relu) {
  if (d % 8 || n % 4) {
    for (int p = 0; p < n; p++)
      for (int j = 0; j < d; j++) {
        float a = 0;
        for (int k = 0; k < c; k++)
          a += x[p * c + k] * w[k * d + j];
        a += bias[j];
        y[p * d + j] = relu && a < 0 ? 0 : a;
      }
    return;
  }
  for (int p = 0; p < n; p += 4)
    for (int j = 0; j < d; j += 8) {
      V a[4][2] = {0};
      for (int k = 0; k < c; k++) {
        V *f = (V *)(w + (j / 8 * c + k) * 8);
        R(u)
        T(t)
#ifdef FUSED
        a[u][t] =
            (V)wasm_f32x4_relaxed_madd(wasm_f32x4_splat(x[(p + u) * c + k]),
                                       (v128_t)f[t], (v128_t)a[u][t]);
#else
        a[u][t] += x[(p + u) * c + k] * f[t];
#endif
      }
      R(u)
      T(t)((V *)(y + (p + u) * d + j))[t] = ACT(a[u][t] + ((V *)(bias + j))[t]);
    }
}
static void depth(float *restrict x, float *restrict y, float *w, float *b,
                  int H, int W, int c, int s, int relu) {
  for (int i = 0; i < H; i += s)
    for (int j = 0; j < W; j += s) {
      if (c >= 16) {
        for (int k = 0; k < c; k += 16) {
          V a[4] = {0};
          for (int u = 0; u < 3; u++)
            for (int v = 0; v < 3; v++) {
              if ((unsigned)(i + u - 1) >= H || (unsigned)(j + v - 1) >= W)
                continue;
              V *r = (V *)(x + ((i + u - 1) * W + j + v - 1) * c + k),
                *f = (V *)(w + (u * 3 + v) * c + k);
              R(t)
#ifdef FUSED
              a[t] = (V)wasm_f32x4_relaxed_madd((v128_t)r[t], (v128_t)f[t],
                                                (v128_t)a[t]);
#else
              a[t] += r[t] * f[t];
#endif
            }
          R(t)((V *)(y + k))[t] = ACT(a[t] + ((V *)(b + k))[t]);
        }
      } else
        for (int k = 0; k < c; k++) {
          float a = 0;
          for (int u = 0; u < 3; u++)
            for (int v = 0; v < 3; v++)
              if ((unsigned)(i + u - 1) < H && (unsigned)(j + v - 1) < W)
                a += x[((i + u - 1) * W + j + v - 1) * c + k] *
                     w[(u * 3 + v) * c + k];
          y[k] = a + b[k];
        }
      y += c;
    }
}
static void patch(float *x, float *y, int H, int W, int c, int s) {
  for (int i = 0; i < H; i += s)
    for (int j = 0; j < W; j += s)
      for (int k = 0; k < c; k++)
        for (int u = 0; u < 3; u++)
          for (int v = 0; v < 3; v++)
            *y++ = (unsigned)(i + u - 1) < H && (unsigned)(j + v - 1) < W
                       ? x[((i + u - 1) * W + j + v - 1) * c + k]
                       : 0;
}
static void pool(float *x, float *y, int H, int W, int c) {
  for (int i = 0; i < H; i += 2)
    for (int j = 0; j < W; j += 2)
      for (int k = 0; k < c; k += 4) {
        V *a = (V *)(x + (i * W + j) * c + k), *b = a + W * c / 4;
        *(V *)y = MAX(MAX(a[0], a[c / 4]), MAX(b[0], b[c / 4]));
        y += 4;
      }
}
static void resize(float *x, float *y, int H, int W, int c, int trans) {
  for (int i = 0; i < 2 * H; i++)
    for (int j = 0; j < 2 * W; j++)
      for (int k = 0; k < c; k += 4) {
        int p = (i / 2 * W + j / 2);
        *(V *)y = *(V *)(x + (trans ? p * 4 + (i % 2 * 2 + j % 2) : p) * c + k);
        y += 4;
      }
}
static void add(float *x, float *b, float *y, int n) {
  for (int i = 0; i < n; i += 4)
    *(V *)(y + i) = *(V *)(x + i) + *(V *)(b + i);
}
static void bn(float *x, float *y, float *w, float *b, int n, int c, int relu) {
  for (int i = 0; i < n; i += c)
    for (int k = 0; k < c; k += 4)
      *(V *)(y + i + k) =
          ACT((*(V *)(x + i + k) * *(V *)(w + k) + *(V *)(b + k)));
}
