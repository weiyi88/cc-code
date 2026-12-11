// 对比测试 S11：S11 隐藏用例 + 原有功能回归。
import { cases as m1 } from './S11.mjs';
import { cases as regress } from './regress.mjs';

export const cases = [...m1, ...regress];
