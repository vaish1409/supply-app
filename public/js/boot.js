/* Runs first. Enables reveal animations, with a fallback so content is never hidden if scripts fail. */
document.documentElement.classList.add('js');
setTimeout(function () { if (!window.Rana) document.documentElement.classList.remove('js'); }, 3000);
