/* =====================================================================
   IFL Jovem BH · Processo Seletivo
   Funções comuns a todas as páginas:
   - carrega config/edicao.json (datas, taxa, links);
   - calcula a situação das inscrições: "antes", "aberto" ou "encerrado";
   - formata datas (sempre no horário de Brasília) e valores;
   - preenche os elementos marcados com data-config e data-config-href;
   - monta o cronograma, o cartão de situação e as contagens regressivas.

   Para ver como a página fica em cada situação sem mudar as datas,
   acrescente ao endereço ?simular=antes, ?simular=aberto ou ?simular=encerrado.

   Modo de teste da diretoria: abra qualquer página com ?teste=CHAVE (o link
   completo aparece no menu "Processo Seletivo > Verificar configuração" da
   planilha). A chave fica guardada nesta aba do navegador; enquanto isso, o site
   se comporta como se as inscrições estivessem abertas e cada inscrição é gravada
   como TESTE. A planilha confere a chave no envio.
   ===================================================================== */
(function () {
  'use strict';

  var FUSO = 'America/Sao_Paulo';
  var SIMULACOES = ['antes', 'aberto', 'encerrado'];
  var CHAVE_SESSAO_TESTE = 'ifl-ps-chave-teste';
  var cacheJSON = {};
  var deslocamentoRelogio = 0;

  /* ---------------- Carregamento ---------------- */

  function carregarJSON(caminho) {
    if (!cacheJSON[caminho]) {
      cacheJSON[caminho] = fetch(caminho, { cache: 'no-cache' }).then(function (resposta) {
        if (!resposta.ok) throw new Error('Não foi possível carregar ' + caminho + ' (' + resposta.status + ').');
        return resposta.json();
      });
    }
    return cacheJSON[caminho];
  }

  function carregarEdicao() {
    return carregarJSON('config/edicao.json').then(prepararEdicao);
  }

  /*
   * Os botões "Entrar na comunidade" (data-config-href="links.comunidade") abrem o formulário
   * da comunidade no site (links.comunidadeSite) ou, se ele estiver vazio, o Google Forms
   * (links.comunidadeWhatsapp). A página do site abre na mesma aba, menos nos botões marcados
   * com data-nova-aba (como o da tela de inscrição recebida, que não pode sumir).
   */
  function prepararEdicao(edicao) {
    var links = edicao.links || (edicao.links = {});
    links.comunidade = links.comunidadeSite || links.comunidadeWhatsapp || '';
    return edicao;
  }

  function parametro(nome) {
    try {
      return new URLSearchParams(window.location.search).get(nome);
    } catch (erro) {
      return null;
    }
  }

  /* ---------------- Relógio ---------------- */

  function agora() {
    return Date.now() + deslocamentoRelogio;
  }

  /*
   * Confere a hora no servidor da planilha. Se o relógio do aparelho estiver errado
   * (diferença acima de 30 segundos), o site passa a usar a hora do servidor.
   */
  function sincronizarRelogio(edicao) {
    var url = edicao && edicao.api && edicao.api.url;
    if (!url || typeof fetch !== 'function') return Promise.resolve(false);
    var inicio = Date.now();
    var controle = typeof AbortController === 'function' ? new AbortController() : null;
    var limite = setTimeout(function () { if (controle) controle.abort(); }, 6000);
    var endereco = url + (url.indexOf('?') === -1 ? '?' : '&') + 'acao=status';
    return fetch(endereco, { cache: 'no-store', signal: controle ? controle.signal : undefined })
      .then(function (resposta) { return resposta.json(); })
      .then(function (dados) {
        clearTimeout(limite);
        var fim = Date.now();
        var servidor = dados && Date.parse(dados.agora);
        if (!servidor || isNaN(servidor)) return false;
        var diferenca = servidor + (fim - inicio) / 2 - fim;
        deslocamentoRelogio = Math.abs(diferenca) > 30000 ? diferenca : 0;
        return true;
      })
      .catch(function () {
        clearTimeout(limite);
        return false;
      });
  }

  /* ---------------- Situação das inscrições ---------------- */

  function simulacao() {
    var valor = parametro('simular');
    return SIMULACOES.indexOf(valor) !== -1 ? valor : '';
  }

  /*
   * Lê a chave do modo de teste. Se veio no endereço (?teste=CHAVE), guarda na aba
   * e tira do endereço, para a chave não ficar à vista nem ir junto se o link for copiado.
   */
  function lerChaveTeste() {
    var chave = parametro('teste');
    try {
      if (chave) {
        window.sessionStorage.setItem(CHAVE_SESSAO_TESTE, chave);
        var endereco = new URL(window.location.href);
        endereco.searchParams.delete('teste');
        window.history.replaceState(null, '', endereco.pathname + endereco.search + endereco.hash);
      }
      return window.sessionStorage.getItem(CHAVE_SESSAO_TESTE) || '';
    } catch (erro) {
      return chave || '';
    }
  }

  var chaveTeste = lerChaveTeste();

  function sairDoModoTeste() {
    try { window.sessionStorage.removeItem(CHAVE_SESSAO_TESTE); } catch (erro) { /* nada a fazer */ }
    window.location.reload();
  }

  /* No modo de teste, o site se comporta como se as inscrições estivessem abertas. */
  function situacao(edicao, instante) {
    var simulada = simulacao();
    if (simulada) return simulada;
    if (chaveTeste) return 'aberto';
    var momento = instante == null ? agora() : instante;
    if (momento < Date.parse(edicao.inscricoes.abertura)) return 'antes';
    if (momento > Date.parse(edicao.inscricoes.encerramento)) return 'encerrado';
    return 'aberto';
  }

  /* ---------------- Formatação ---------------- */

  function formatador(opcoes) {
    var base = { timeZone: FUSO };
    for (var chave in opcoes) base[chave] = opcoes[chave];
    return new Intl.DateTimeFormat('pt-BR', base);
  }

  var formatos = {
    dataLonga: formatador({ day: 'numeric', month: 'long', year: 'numeric' }),
    dataCurta: formatador({ day: '2-digit', month: '2-digit', year: 'numeric' }),
    diaMes: formatador({ day: 'numeric', month: 'long' }),
    diaSemana: formatador({ weekday: 'long' }),
    hora: formatador({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    partes: formatador({ day: 'numeric', month: 'numeric', year: 'numeric' })
  };
  var formatoMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  function comoData(valor) {
    return valor instanceof Date ? valor : new Date(valor);
  }

  function dataLonga(valor) { return formatos.dataLonga.format(comoData(valor)); }
  function dataCurta(valor) { return formatos.dataCurta.format(comoData(valor)); }
  function diaMes(valor) { return formatos.diaMes.format(comoData(valor)); }
  function diaSemana(valor) { return formatos.diaSemana.format(comoData(valor)); }
  function hora(valor) { return formatos.hora.format(comoData(valor)).replace(':', 'h'); }
  function moeda(valor) { return formatoMoeda.format(Number(valor)); }

  /* Data de hoje em Brasília, no formato {dia, mes, ano}. */
  function hojeEmBrasilia(instante) {
    var resultado = {};
    formatos.partes.formatToParts(new Date(instante == null ? agora() : instante)).forEach(function (parte) {
      if (parte.type === 'day') resultado.dia = Number(parte.value);
      if (parte.type === 'month') resultado.mes = Number(parte.value);
      if (parte.type === 'year') resultado.ano = Number(parte.value);
    });
    return resultado;
  }

  /* "aaaa-mm-dd" de hoje em Brasília, para comparar com o cronograma. */
  function hojeISO(instante) {
    var h = hojeEmBrasilia(instante);
    return h.ano + '-' + (h.mes < 10 ? '0' : '') + h.mes + '-' + (h.dia < 10 ? '0' : '') + h.dia;
  }

  var FORMATOS_ATRIBUTO = {
    'moeda': moeda,
    'data-longa': dataLonga,
    'data-curta': dataCurta,
    'dia-mes': diaMes,
    'dia-semana': diaSemana,
    'hora': hora
  };

  /* ---------------- Preenchimento da página ---------------- */

  function obter(objeto, caminho) {
    return caminho.split('.').reduce(function (atual, chave) {
      return atual == null ? undefined : atual[chave];
    }, objeto);
  }

  function preencher(raiz, edicao) {
    raiz.querySelectorAll('[data-config]').forEach(function (elemento) {
      var valor = obter(edicao, elemento.getAttribute('data-config'));
      if (valor == null || valor === '') {
        if (elemento.hasAttribute('data-ocultar-vazio')) elemento.hidden = true;
        return;
      }
      var formato = FORMATOS_ATRIBUTO[elemento.getAttribute('data-formato')];
      elemento.textContent = formato ? formato(valor) : String(valor);
    });
    raiz.querySelectorAll('[data-config-href]').forEach(function (elemento) {
      var caminho = elemento.getAttribute('data-config-href');
      var valor = obter(edicao, caminho);
      if (!valor) {
        if (elemento.hasAttribute('data-ocultar-vazio')) elemento.hidden = true;
        return;
      }
      elemento.setAttribute('href', valor);
      if (caminho === 'links.comunidade' && !elemento.hasAttribute('data-nova-aba') &&
        !/^[a-z][a-z0-9+.-]*:/i.test(valor)) abrirNaMesmaAba(elemento);
    });
    raiz.querySelectorAll('[data-ocultar-sem]').forEach(function (elemento) {
      var valor = obter(edicao, elemento.getAttribute('data-ocultar-sem'));
      elemento.hidden = !valor;
    });
  }

  /* Página do próprio site: abre na mesma aba, sem o aviso "(abre em nova aba)" dos leitores de tela. */
  function abrirNaMesmaAba(elemento) {
    elemento.removeAttribute('target');
    elemento.removeAttribute('rel');
    elemento.querySelectorAll('.oculto-visualmente').forEach(function (aviso) {
      aviso.textContent = aviso.textContent.replace(/\s*\(abre em nova aba\)/, '');
      if (!aviso.textContent.trim()) aviso.remove();
    });
  }

  /* Mostra só os elementos marcados para a situação atual (data-mostrar-em="antes aberto"). */
  function aplicarSituacao(raiz, atual) {
    raiz.querySelectorAll('[data-mostrar-em]').forEach(function (elemento) {
      var estados = elemento.getAttribute('data-mostrar-em').split(/\s+/);
      elemento.hidden = estados.indexOf(atual) === -1;
    });
  }

  /* ---------------- Cronograma ---------------- */

  function renderizarCronograma(lista, edicao) {
    var hoje = hojeISO();
    var atualMarcado = false;
    lista.textContent = '';
    (edicao.cronograma || []).forEach(function (item) {
      var li = document.createElement('li');
      if (!atualMarcado && item.fim && item.fim >= hoje) {
        li.className = 'atual';
        atualMarcado = true;
        if (item.inicio && item.inicio <= hoje) li.setAttribute('aria-current', 'step');
      }
      var quando = document.createElement('span');
      quando.className = 'linha-do-tempo__quando';
      quando.textContent = item.quando;
      var titulo = document.createElement('h3');
      titulo.textContent = item.etapa;
      var descricao = document.createElement('p');
      descricao.textContent = item.descricao;
      li.appendChild(quando);
      li.appendChild(titulo);
      li.appendChild(descricao);
      lista.appendChild(li);
    });
  }

  /* ---------------- Contagem regressiva ---------------- */

  var contagens = [];

  function pararContagens() {
    contagens.forEach(function (id) { clearInterval(id); });
    contagens = [];
  }

  function plural(n, singular, pluralTexto) {
    return n + ' ' + (n === 1 ? singular : pluralTexto);
  }

  /*
   * Desenha dias, horas, minutos e segundos até "alvo" (em milissegundos).
   * Quando chega a zero, chama aoTerminar (por exemplo, para abrir o formulário).
   */
  function iniciarContagem(elemento, alvo, aoTerminar) {
    var unidades = [
      ['dias', 'dias'],
      ['horas', 'horas'],
      ['minutos', 'min'],
      ['segundos', 'seg']
    ];
    elemento.textContent = '';
    elemento.classList.add('contagem');
    var numeros = {};
    unidades.forEach(function (unidade) {
      var item = document.createElement('div');
      item.className = 'contagem__item';
      item.setAttribute('aria-hidden', 'true');
      var numero = document.createElement('span');
      numero.className = 'contagem__numero';
      var rotulo = document.createElement('span');
      rotulo.className = 'contagem__rotulo';
      rotulo.textContent = unidade[1];
      item.appendChild(numero);
      item.appendChild(rotulo);
      elemento.appendChild(item);
      numeros[unidade[0]] = numero;
    });
    var leitor = document.createElement('p');
    leitor.className = 'oculto-visualmente';
    elemento.appendChild(leitor);

    function atualizar() {
      var resto = Math.max(0, alvo - agora());
      var segundosTotais = Math.floor(resto / 1000);
      var dias = Math.floor(segundosTotais / 86400);
      var horas = Math.floor((segundosTotais % 86400) / 3600);
      var minutos = Math.floor((segundosTotais % 3600) / 60);
      var segundos = segundosTotais % 60;
      numeros.dias.textContent = String(dias);
      numeros.horas.textContent = (horas < 10 ? '0' : '') + horas;
      numeros.minutos.textContent = (minutos < 10 ? '0' : '') + minutos;
      numeros.segundos.textContent = (segundos < 10 ? '0' : '') + segundos;
      leitor.textContent = 'Faltam ' + plural(dias, 'dia', 'dias') + ', ' + plural(horas, 'hora', 'horas') +
        ' e ' + plural(minutos, 'minuto', 'minutos') + '.';
      if (resto <= 0) {
        clearInterval(id);
        if (typeof aoTerminar === 'function') aoTerminar();
      }
    }
    var id = setInterval(atualizar, 1000);
    contagens.push(id);
    atualizar();
  }

  /* ---------------- Cartão de situação (página inicial) ---------------- */

  function clonarModelo(id) {
    var modelo = document.getElementById(id);
    return modelo ? modelo.content.cloneNode(true) : null;
  }

  function renderizarCartaoStatus(destino, edicao, atual) {
    var conteudo = clonarModelo('modelo-status-' + atual);
    if (!conteudo) return;
    preencher(conteudo, edicao);
    var contagem = conteudo.querySelector('[data-contagem]');
    destino.textContent = '';
    destino.appendChild(conteudo);
    if (contagem) {
      var alvo = contagem.getAttribute('data-contagem') === 'abertura'
        ? Date.parse(edicao.inscricoes.abertura)
        : Date.parse(edicao.inscricoes.encerramento);
      iniciarContagem(contagem, alvo, function () { atualizarPagina(edicao); });
    }
  }

  /* ---------------- Página ---------------- */

  var aoMudarSituacao = [];

  function atualizarPagina(edicao) {
    pararContagens();
    var atual = situacao(edicao);
    document.documentElement.setAttribute('data-situacao', atual);
    aplicarSituacao(document, atual);
    var cartao = document.querySelector('[data-status-inscricoes]');
    if (cartao) renderizarCartaoStatus(cartao, edicao, atual);
    var cronograma = document.querySelector('[data-cronograma]');
    if (cronograma) renderizarCronograma(cronograma, edicao);
    aoMudarSituacao.forEach(function (funcao) { funcao(atual, edicao); });
    return atual;
  }

  function marcarAnoAtual() {
    document.querySelectorAll('[data-ano-atual]').forEach(function (elemento) {
      elemento.textContent = String(hojeEmBrasilia(Date.now()).ano);
    });
  }

  function mostrarFaixaSimulacao() {
    var simulada = simulacao();
    if (!simulada) return;
    var nomes = { antes: 'antes da abertura', aberto: 'com as inscrições abertas', encerrado: 'depois do encerramento' };
    var faixa = document.createElement('div');
    faixa.className = 'faixa-modo';
    faixa.setAttribute('role', 'status');
    faixa.textContent = 'Simulação: você está vendo o site ' + nomes[simulada] + '. As datas reais não mudaram.';
    document.body.insertBefore(faixa, document.body.firstChild);
  }

  function mostrarFaixaTeste() {
    if (!chaveTeste) return;
    var faixa = document.createElement('div');
    faixa.className = 'faixa-modo';
    faixa.setAttribute('role', 'status');
    faixa.appendChild(document.createTextNode(
      'Modo de teste: a inscrição está liberada e cada envio é gravado como TESTE na planilha. '));
    /* Fora do modo de teste, o link do formulário só é divulgado na comunidade; aqui ele fica à mão. */
    if (!/inscricao\.html$/.test(window.location.pathname)) {
      var abrir = document.createElement('a');
      abrir.className = 'botao botao--link';
      abrir.href = 'inscricao.html';
      abrir.textContent = 'Abrir o formulário';
      faixa.appendChild(abrir);
      faixa.appendChild(document.createTextNode(' · '));
    }
    var sair = document.createElement('button');
    sair.type = 'button';
    sair.className = 'botao botao--link';
    sair.textContent = 'Sair do modo de teste';
    sair.addEventListener('click', sairDoModoTeste);
    faixa.appendChild(sair);
    document.body.insertBefore(faixa, document.body.firstChild);
  }

  var pronto = new Promise(function (resolver, rejeitar) {
    function iniciar() {
      marcarAnoAtual();
      mostrarFaixaSimulacao();
      mostrarFaixaTeste();
      carregarEdicao().then(function (edicao) {
        preencher(document, edicao);
        atualizarPagina(edicao);
        resolver(edicao);
        sincronizarRelogio(edicao).then(function (ajustou) {
          if (ajustou && deslocamentoRelogio !== 0) atualizarPagina(edicao);
        });
      }).catch(function (erro) {
        document.documentElement.setAttribute('data-situacao', 'erro');
        rejeitar(erro);
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
  });
  pronto.catch(function () { /* cada página trata o erro do seu jeito */ });

  window.IFL = {
    pronto: pronto,
    carregarJSON: carregarJSON,
    carregarEdicao: carregarEdicao,
    parametro: parametro,
    agora: agora,
    situacao: situacao,
    simulacao: simulacao,
    chaveTeste: function () { return chaveTeste; },
    hojeEmBrasilia: hojeEmBrasilia,
    dataLonga: dataLonga,
    dataCurta: dataCurta,
    diaMes: diaMes,
    diaSemana: diaSemana,
    hora: hora,
    moeda: moeda,
    preencher: preencher,
    aplicarSituacao: aplicarSituacao,
    clonarModelo: clonarModelo,
    iniciarContagem: iniciarContagem,
    pararContagens: pararContagens,
    atualizarPagina: atualizarPagina,
    aoMudarSituacao: function (funcao) { aoMudarSituacao.push(funcao); }
  };
})();
