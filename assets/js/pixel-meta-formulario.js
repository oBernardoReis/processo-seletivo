/*
 * IFL Jovem BH · Processo Seletivo
 * Pixel da Meta nas páginas com formulário (inscricao.html e comunidade.html): só a visita e o envio.
 *
 * Essas páginas não carregam o código da Meta (o fbevents.js de assets/js/pixel-meta.js). Na Meta, o
 * pixel está com a correspondência avançada automática ligada: o código dela leria os campos da
 * página e mandaria à Meta o e-mail, o nome e o telefone de quem preenche. Em vez dele, este
 * arquivo avisa a Meta por uma imagem, como o <noscript> das outras páginas, de duas coisas:
 *   - a visita (PageView), quando a página abre;
 *   - a conversão EVENTO_ENVIO, quando a planilha confirma o envio do formulário
 *     (formulario.js e comunidade.js chamam window.IFLPixelMeta.envioConfirmado()).
 * O evento é o mesmo nos dois formulários: na Meta, o endereço da página diz qual deles foi enviado.
 * Junto vão só o endereço da página, sem o que vem depois do "?", e os identificadores que o
 * pixel gravou nas outras páginas (cookies _fbp e _fbc), para a Meta ligar o envio ao anúncio.
 * Nenhuma resposta do formulário vai junto.
 *
 * O ID precisa ser o mesmo de assets/js/pixel-meta.js ("npm run verificar" confere). O nome do
 * evento é o que aparece no Gerenciador de Eventos da Meta: se mudar aqui, avise quem cuida dos
 * anúncios.
 */
(function () {
  'use strict';

  var PIXEL_META = '2403349546653772';
  var EVENTO_ENVIO = 'Lead PS';

  function cookie(nome) {
    var partes = ('; ' + document.cookie).split('; ' + nome + '=');
    return partes.length > 1 ? partes[1].split(';')[0] : '';
  }

  /* Clique no anúncio: o cookie _fbc ou, se a pessoa veio direto do anúncio para esta página, o fbclid do endereço. */
  function cliqueNoAnuncio() {
    var fbc = cookie('_fbc');
    if (fbc) return fbc;
    var fbclid = new URLSearchParams(window.location.search).get('fbclid');
    return fbclid ? 'fb.1.' + Date.now() + '.' + fbclid : '';
  }

  var clique = cliqueNoAnuncio();

  function avisar(evento) {
    var parametros = {
      id: PIXEL_META,
      ev: evento,
      dl: window.location.origin + window.location.pathname,
      ts: String(Date.now()),
      fbp: cookie('_fbp'),
      fbc: clique
    };
    var consulta = Object.keys(parametros).filter(function (nome) { return parametros[nome]; }).map(function (nome) {
      return nome + '=' + encodeURIComponent(parametros[nome]);
    }).join('&');
    new Image(1, 1).src = 'https://www.facebook.com/tr/?' + consulta;
  }

  window.IFLPixelMeta = {
    envioConfirmado: function () { avisar(EVENTO_ENVIO); }
  };

  avisar('PageView');
})();
