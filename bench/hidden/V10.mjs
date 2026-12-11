// 对比测试 S10：S10 隐藏用例 + 原有功能回归。
import { cases as s10 } from './S10.mjs';
import { cases as regress } from './regress.mjs';

export const cases = [...s10, ...regress];
