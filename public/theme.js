try {
  document.documentElement.dataset.theme = localStorage.getItem('qcp-theme') || 'dark';
} catch (e) {}
