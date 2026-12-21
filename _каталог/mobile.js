(function(){
 const menu=document.getElementById('mobile-menu'),close=document.getElementById('mobile-close'),back=document.getElementById('mobile-backdrop');
 function toggle(open){document.body.classList.toggle('menu-open',open);menu.setAttribute('aria-expanded',String(open));back.hidden=!open;}
 menu.addEventListener('click',()=>toggle(true));close.addEventListener('click',()=>toggle(false));back.addEventListener('click',()=>toggle(false));
 document.getElementById('book-list').addEventListener('click',e=>{if(e.target.closest('button.book-button'))toggle(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false);});
})();
