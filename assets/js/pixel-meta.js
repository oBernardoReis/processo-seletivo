/*
 * IFL Jovem BH · Processo Seletivo
 * Pixel da Meta (Facebook e Instagram): mede as visitas e o resultado dos anúncios.
 *
 * Só as páginas sem formulário carregam este arquivo (início, aviso de privacidade e 404),
 * e só a Content-Security-Policy delas libera a Meta. As páginas de inscrição e da comunidade
 * ficam sem o pixel, para que nenhuma resposta chegue à Meta: "npm run verificar" confere isso.
 * O aviso de privacidade (privacidade.html) explica o uso.
 *
 * Para trocar de pixel, mude PIXEL_META aqui e no <noscript> dessas páginas (veja o manual).
 */
(function () {
  var PIXEL_META = '2403349546653772';

  /* Código-base da Meta, o mesmo que ela fornece, num arquivo do site para respeitar a CSP. */
  !function (f, b, e, v, n, t, s) {
    if (f.fbq) return;
    n = f.fbq = function () {
      n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
    };
    if (!f._fbq) f._fbq = n;
    n.push = n; n.loaded = !0; n.version = '2.0';
    n.queue = []; t = b.createElement(e); t.async = !0;
    t.src = v; s = b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t, s);
  }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');

  window.fbq('init', PIXEL_META);
  window.fbq('track', 'PageView');
})();
