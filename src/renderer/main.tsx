/**
 * 渲染进程挂载点。
 *
 * 令牌层先加载：所有组件样式都引用 var(--*)，令牌缺失时页面会掉回浏览器默认样式。
 */

import { render } from 'preact';
import { App } from './app.tsx';
import './styles/tokens.css';
import './styles/app.css';
import './styles/workbench-extras.css';

const mountPoint = document.getElementById('root');
if (!mountPoint) {
  throw new Error('渲染层挂载点缺失：index.html 里应当有 <div id="root"></div>');
}

render(<App />, mountPoint);
