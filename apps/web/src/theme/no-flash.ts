import { THEME_STORAGE_KEY } from './theme.ts'

/**
 * Inline <head> script mirroring resolveTheme/applyTheme. Runs before CSS paints so pages never flash
 * the wrong theme. Its exact text is hashed into the Content-Security-Policy at build time.
 */
export const NO_FLASH_SCRIPT = `(function(){var p;try{p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}if(p!=="light"&&p!=="dark")p="system";var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"})()`
