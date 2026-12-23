export function hideGestureTipAfter(delay = 5000) {
  window.setTimeout(() => {
    document.querySelector('#gesture-tip')?.classList.add('hidden');
  }, delay);
}
