import './styles.css';
import { strings } from './strings.js';
import { Globe } from './globe.js';

document.title = strings.title;
document.querySelector('#brand-title').textContent = strings.title;
document.querySelector('#gesture-tip').textContent = window.matchMedia('(pointer: coarse)').matches
  ? strings.gestureTipTouch
  : strings.gestureTip;
document.querySelector('.intro-line--1').textContent = strings.introLine1;

const canvas = document.querySelector('#globe');
new Globe(canvas).start();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
}
