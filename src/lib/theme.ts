export const THEME_KEY = "monet-theme";

/** Runs before first paint so the page never flashes the wrong mode. */
export const themeScript = `(function(){var t=null;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}document.documentElement.dataset.mode=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'})()`;
