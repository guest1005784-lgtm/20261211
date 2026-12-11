/* Theme, manual navigation, POS screenshots, and printing. */
(() => {
  'use strict';

  function initializeTheme() {
    const root = document.documentElement;
    const button = document.getElementById('theme');

    function setTheme(dark) {
      root.classList.toggle('dark', dark);
      button.textContent = dark ? '☀ 라이트 모드' : '◐ 다크 모드';
      button.setAttribute('aria-pressed', String(dark));
      try {
        localStorage.setItem('ione-pos-theme', dark ? 'dark' : 'light');
      } catch (_) {}
    }

    try {
      setTheme(localStorage.getItem('ione-pos-theme') === 'dark');
    } catch (_) {}
    button.addEventListener('click', () => {
      setTheme(!root.classList.contains('dark'));
    });
  }

  function initializeGallery() {
    const track = document.getElementById('gallery-track');
    const slides = [...track.querySelectorAll('.gallery-slide')];
    const dots = [...document.querySelectorAll('#gallery-dots button')];
    const previous = document.getElementById('gallery-prev');
    const next = document.getElementById('gallery-next');
    const counter = document.getElementById('gallery-counter');
    const dialog = document.getElementById('gallery-dialog');
    const fullImage = document.getElementById('gallery-full');
    let current = 0;

    function slideOffset(index) {
      return slides[index].offsetLeft - slides[0].offsetLeft;
    }

    function update(index) {
      current = index;
      counter.textContent =
        String(index + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
      previous.disabled = index === 0;
      next.disabled = index === slides.length - 1;
      dots.forEach((dot, dotIndex) => {
        dot.setAttribute('aria-current', String(dotIndex === index));
      });
    }

    function go(index) {
      const target = Math.max(0, Math.min(slides.length - 1, index));
      update(target);
      track.scrollTo({
        left: slideOffset(target),
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }

    previous.addEventListener('click', () => go(current - 1));
    next.addEventListener('click', () => go(current + 1));
    dots.forEach((dot, index) => dot.addEventListener('click', () => go(index)));
    track.addEventListener(
      'scroll',
      () => {
        let nearest = 0;
        slides.forEach((slide, index) => {
          if (
            Math.abs(slideOffset(index) - track.scrollLeft) <
            Math.abs(slideOffset(nearest) - track.scrollLeft)
          ) {
            nearest = index;
          }
        });
        update(nearest);
      },
      { passive: true },
    );
    track.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        go(current + (event.key === 'ArrowRight' ? 1 : -1));
      }
    });
    slides.forEach((slide) => {
      const image = slide.querySelector('img');
      function zoom() {
        fullImage.src = image.src;
        fullImage.alt = image.alt;
        document.getElementById('gallery-dialog-title').textContent =
          slide.querySelector('h3').textContent;
        if (typeof dialog.showModal === 'function') dialog.showModal();
      }
      image.addEventListener('click', zoom);
      image.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          zoom();
        }
      });
    });
    document.getElementById('gallery-close').addEventListener('click', () => {
      dialog.close();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    update(0);
  }

  function initializeStaffLayout() {
    const desktop = window.matchMedia('screen and (min-width: 1100px)');
    const groups = [...document.querySelectorAll('#panel-staff .staff-steps')];
    let frame;

    function layout() {
      frame = undefined;
      groups.forEach((group) => {
        const cards = [...group.children];
        if (!desktop.matches) {
          group.classList.remove('is-staggered');
          cards.forEach((card) => {
            card.style.removeProperty('--staff-row-start');
            card.style.removeProperty('--staff-row-span');
          });
          return;
        }
        if (!group.getBoundingClientRect().width) return;

        // Keep DOM/keyboard order 1, 2, 3... while odd/even cards stack independently.
        const heights = cards.map((card) => Math.ceil(card.getBoundingClientRect().height));
        const nextRow = [1, 1];
        cards.forEach((card, index) => {
          const column = index % 2;
          card.style.setProperty('--staff-row-start', nextRow[column]);
          card.style.setProperty('--staff-row-span', heights[index]);
          nextRow[column] += heights[index] + 12;
        });
        group.classList.add('is-staggered');
      });
    }

    function scheduleLayout() {
      if (!frame) frame = requestAnimationFrame(layout);
    }

    const observer = new ResizeObserver(scheduleLayout);
    groups.forEach((group) => {
      observer.observe(group);
      [...group.children].forEach((card) => observer.observe(card));
    });
    desktop.addEventListener('change', scheduleLayout);
    scheduleLayout();
  }

  function initializeTabs() {
    const keys = ['pos', 'staff', 'check'];
    const tabs = keys.map((key) => document.getElementById('tab-' + key));
    const headings = {
      pos: ['POS 결제 업무 매뉴얼', '기본 결제 절차부터 상황별 포스 처리까지 · 직원용 가이드'],
      staff: ['근무자 매뉴얼', '근무 중 방 청소부터 마감 업무까지 · 직원용 가이드'],
      check: ['마감 업무 체크리스트', '상시 업무 제외 · 구역별 마감 진행 확인'],
    };

    function activate(key, scroll = true) {
      keys.forEach((panelKey, index) => {
        const active = panelKey === key;
        tabs[index].setAttribute('aria-selected', String(active));
        tabs[index].tabIndex = active ? 0 : -1;
        document.getElementById('panel-' + panelKey).hidden = !active;
        document.getElementById('index-' + panelKey).hidden = !active;
      });
      document.getElementById('manual-heading').textContent = headings[key][0];
      document.getElementById('manual-subtitle').textContent = headings[key][1];
      if (scroll) {
        if (location.hash) {
          history.replaceState(null, '', location.pathname + location.search);
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activate(keys[index]));
      tab.addEventListener('keydown', (event) => {
        let target;
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          target = (index + (event.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
        } else if (event.key === 'Home') target = 0;
        else if (event.key === 'End') target = keys.length - 1;
        else return;
        event.preventDefault();
        activate(keys[target]);
        tabs[target].focus();
      });
    });

    function activateFromHash() {
      if (location.hash.startsWith('#check-')) activate('check', false);
      else if (location.hash.startsWith('#staff-')) activate('staff', false);
      else if (location.hash) activate('pos', false);
    }
    activateFromHash();
    window.addEventListener('hashchange', activateFromHash);
  }

  initializeTheme();
  initializeGallery();
  initializeTabs();
  initializeStaffLayout();
  document.querySelector('[data-action="print"]').addEventListener('click', () => {
    window.print();
  });
})();
