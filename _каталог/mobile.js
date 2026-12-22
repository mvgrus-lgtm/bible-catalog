(function(){
 const menu=document.getElementById('mobile-menu'),close=document.getElementById('mobile-close'),back=document.getElementById('mobile-backdrop');
 function toggle(open){document.body.classList.toggle('menu-open',open);menu.setAttribute('aria-expanded',String(open));back.hidden=!open;}
 menu.addEventListener('click',()=>toggle(true));close.addEventListener('click',()=>toggle(false));back.addEventListener('click',()=>toggle(false));
 document.getElementById('book-list').addEventListener('click',e=>{if(e.target.closest('button.book-button'))toggle(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false);});
})();

(() => {
  const header = document.querySelector('.mobile-catalog .compact-header');
  let previousTop = Math.max(0, window.scrollY);
  let movement = 0;
  let hidden = false;

  function setHidden(value) {
    if (value === hidden) return;
    hidden = value;
    header.classList.toggle('scroll-hidden', value);
    header.inert = value;
    movement = 0;
  }

  window.addEventListener('scroll', () => {
    const top = Math.max(0, window.scrollY);
    const delta = top - previousTop;
    previousTop = top;

    if (top <= 2 || document.body.classList.contains('menu-open')) {
      setHidden(false);
      movement = 0;
      return;
    }

    if (!delta) return;
    if (Math.sign(delta) !== Math.sign(movement)) movement = 0;
    movement += delta;

    const cardHeight = document.querySelector('#grid .card')?.offsetHeight || 160;
    if (hidden && movement <= -cardHeight) {
      setHidden(false);
    } else if (!hidden && movement >= 18 && top >= header.offsetHeight) {
      const search = document.getElementById('search');
      if (document.activeElement === search) search.blur();
      setHidden(true);
    }
  }, { passive: true });
})();
