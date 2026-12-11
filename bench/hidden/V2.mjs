// 对比测试 S2：S2 隐藏用例 + 原有功能回归。
import { cases as s2 } from './S2.mjs';
import { cases as regress } from './regress.mjs';

export const cases = [...s2, ...regress];
