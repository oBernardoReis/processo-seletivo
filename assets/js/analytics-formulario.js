/*
 * IFL Jovem BH · Processo Seletivo
 * Google Analytics nas páginas com formulário (inscricao.html e comunidade.html).
 *
 * Essas páginas não carregam o código do Google: ele sabe procurar e-mail, telefone e nome nos
 * campos. Quem carrega é medicao.html, uma página vazia que este arquivo abre escondida. Ela conta
 * a visita, com o endereço da página de fora, e recebe só um aviso: que a planilha confirmou uma
 * inscrição (evento EVENTO_INSCRICAO). Nenhuma resposta passa por aqui.
 *
 * O nome do evento é o que aparece nos relatórios: se mudar aqui, mude também em Administrador ›
 * Eventos, no Google Analytics.
 */
(function () {
  'use strict';

  var EVENTO_INSCRICAO = 'inscricao_concluida';

  var medicao = document.createElement('iframe');
  medicao.hidden = true;
  medicao.title = 'Medição de visitas';
  medicao.referrerPolicy = 'no-referrer';
  medicao.src = 'medicao.html';
  document.body.appendChild(medicao);

  window.IFLAnalytics = {
    /* formulario.js chama quando a planilha confirma a inscrição. */
    inscricaoConcluida: function () {
      var janela = medicao.contentWindow;
      if (janela && typeof janela.gtag === 'function') janela.gtag('event', EVENTO_INSCRICAO);
    }
  };
})();
