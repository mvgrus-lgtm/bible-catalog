(function(){
 const menu=document.getElementById('mobile-menu'),close=document.getElementById('mobile-close'),back=document.getElementById('mobile-backdrop');
 function toggle(open){document.body.classList.toggle('menu-open',open);menu.setAttribute('aria-expanded',String(open));back.hidden=!open;}
 menu.addEventListener('click',()=>toggle(true));close.addEventListener('click',()=>toggle(false));back.addEventListener('click',()=>toggle(false));
 document.getElementById('book-list').addEventListener('click',e=>{if(e.target.closest('button.book-button'))toggle(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false);});
})();

(() => {
  const header = document.querySelector('.mobile-catalog .compact-header');
  const results = document.getElementById('results');
  let previousTop = results.scrollTop;
  let offset = 0;
  let headerHeight = header.offsetHeight;

  function updateOffset(value) {
    offset = Math.max(0, Math.min(headerHeight, value));
    header.style.setProperty('--header-offset', offset + 'px');
    header.inert = headerHeight > 0 && offset >= headerHeight;
    // The larger gallery can clamp scrolling at its lower edge.
    previousTop = Math.max(0, results.scrollTop);
  }

  new ResizeObserver(() => {
    headerHeight = header.offsetHeight;
    updateOffset(offset);
  }).observe(header);

  results.addEventListener('scroll', () => {
    const top = Math.max(0, results.scrollTop);
    const delta = top - previousTop;
    previousTop = top;

    if (top <= 2) {
      updateOffset(0);
      return;
    }

    if (!delta || document.body.classList.contains('menu-open') ||
        header.contains(document.activeElement) ||
        !document.getElementById('section-menu').hidden) return;

    updateOffset(offset + delta * (delta < 0 ? 3 : 1));
  }, { passive: true });
})();
