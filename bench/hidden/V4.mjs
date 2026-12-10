// 对比测试 S4：S4 隐藏用例 + 原有功能回归。
import { cases as s4 } from './S4.mjs';
import { cases as regress } from './regress.mjs';

export const cases = [...s4, ...regress];
