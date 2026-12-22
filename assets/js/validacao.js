/* =====================================================================
   IFL Jovem BH · Processo Seletivo
   Regras de validação das respostas.

   Este arquivo é usado em dois lugares:
   - no site (site/assets/js/validacao.js), para avisar o candidato na hora;
   - no Apps Script da planilha (apps-script/Validacao.js), que confere tudo
     de novo antes de gravar.
   Os dois precisam ser idênticos. Edite só o do site e depois rode
   "npm run sincronizar" (os testes acusam se as cópias ficarem diferentes).
   ===================================================================== */
(function (global, fabrica) {
  var api = fabrica();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    global.IFLValidacao = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var LIMITE_TEXTO_CURTO = 300;
  var LIMITE_TEXTO_LONGO = 4000;
  var LIMITE_OUTRO = 200;
  var PREFIXO_OUTRO = 'Outro: ';

  var TIPOS_ARQUIVO = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'image/heif': 'heif',
    'application/pdf': 'pdf'
  };
  var EXTENSOES_ARQUIVO = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp', heic: 'heic', heif: 'heif', pdf: 'pdf' };

  var DOMINIOS_COMUNS = [
    'gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.br', 'icloud.com',
    'live.com', 'msn.com', 'uol.com.br', 'bol.com.br', 'terra.com.br', 'hotmail.com.br',
    'outlook.com.br', 'me.com', 'protonmail.com', 'proton.me'
  ];
  var CORRECOES_DIRETAS = { 'gmail.com.br': 'gmail.com', 'gmail.br': 'gmail.com', 'icloud.com.br': 'icloud.com' };

  /* Formato oficial de e-mail da especificação HTML, exigindo ao menos um ponto no domínio. */
  var REGEX_EMAIL = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

  /* ---------------- Textos ---------------- */

  function somenteDigitos(valor) {
    return String(valor == null ? '' : valor).replace(/\D+/g, '');
  }

  /* Tira espaços das pontas, caracteres de controle e padroniza quebras de linha. */
  function limparTexto(valor) {
    return String(valor == null ? '' : valor)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
  }

  function limiteDe(pergunta) {
    if (pergunta && pergunta.limite) return pergunta.limite;
    return pergunta && pergunta.tipo === 'texto-longo' ? LIMITE_TEXTO_LONGO : LIMITE_TEXTO_CURTO;
  }

  /* ---------------- CPF ---------------- */

  function validarCPF(valor) {
    var cpf = somenteDigitos(valor);
    if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
    for (var posicao = 9; posicao < 11; posicao++) {
      var soma = 0;
      for (var i = 0; i < posicao; i++) soma += Number(cpf.charAt(i)) * (posicao + 1 - i);
      var digito = ((soma * 10) % 11) % 10;
      if (digito !== Number(cpf.charAt(posicao))) return false;
    }
    return true;
  }

  function formatarCPF(valor) {
    var d = somenteDigitos(valor).slice(0, 11);
    if (d.length <= 3) return d;
    if (d.length <= 6) return d.slice(0, 3) + '.' + d.slice(3);
    if (d.length <= 9) return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6);
    return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9);
  }

  /* ---------------- E-mail ---------------- */

  function normalizarEmail(valor) {
    return String(valor == null ? '' : valor).trim().toLowerCase();
  }

  function validarEmail(valor) {
    var email = normalizarEmail(valor);
    if (email.length > 254 || email.indexOf('..') !== -1) return false;
    if (!REGEX_EMAIL.test(email)) return false;
    var tld = email.split('.').pop();
    return /^[a-z]{2,}$/.test(tld);
  }

  function distancia(a, b) {
    var linha = [];
    for (var j = 0; j <= b.length; j++) linha[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var anterior = linha[0];
      linha[0] = i;
      for (var k = 1; k <= b.length; k++) {
        var guardado = linha[k];
        linha[k] = Math.min(linha[k] + 1, linha[k - 1] + 1, anterior + (a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1));
        anterior = guardado;
      }
    }
    return linha[b.length];
  }

  /* Sugere a correção de domínios digitados errado, como "gmail.con" ou "hotmial.com". */
  function sugerirEmail(valor) {
    var email = normalizarEmail(valor);
    var arroba = email.lastIndexOf('@');
    if (arroba < 1) return '';
    var usuario = email.slice(0, arroba);
    var dominio = email.slice(arroba + 1);
    if (!dominio) return '';
    if (CORRECOES_DIRETAS[dominio]) return usuario + '@' + CORRECOES_DIRETAS[dominio];
    if (DOMINIOS_COMUNS.indexOf(dominio) !== -1) return '';
    var melhor = '';
    var menor = 3;
    for (var i = 0; i < DOMINIOS_COMUNS.length; i++) {
      var d = distancia(dominio, DOMINIOS_COMUNS[i]);
      if (d < menor) { menor = d; melhor = DOMINIOS_COMUNS[i]; }
    }
    if (!melhor || dominio.length < 5) return '';
    return usuario + '@' + melhor;
  }

  /* ---------------- Telefone ---------------- */

  /* Devolve só os dígitos com DDD, sem o código do país (55) e sem zeros à esquerda. */
  function normalizarTelefone(valor) {
    var d = somenteDigitos(valor).replace(/^0+/, '');
    if ((d.length === 12 || d.length === 13) && d.indexOf('55') === 0) d = d.slice(2);
    return d;
  }

  function validarTelefone(valor) {
    var d = normalizarTelefone(valor);
    if (d.length !== 10 && d.length !== 11) return false;
    if (d.charAt(0) === '0' || d.charAt(1) === '0') return false;
    if (d.length === 11) return d.charAt(2) === '9';
    return /[2-5]/.test(d.charAt(2));
  }

  function formatarTelefone(valor) {
    var d = somenteDigitos(valor);
    if (d.length > 11) d = normalizarTelefone(d);
    d = d.slice(0, 11);
    if (!d) return '';
    if (d.length <= 2) return '(' + d;
    var ddd = d.slice(0, 2);
    var resto = d.slice(2);
    if (resto.length <= 4) return '(' + ddd + ') ' + resto;
    if (d.length <= 10) return '(' + ddd + ') ' + resto.slice(0, 4) + '-' + resto.slice(4);
    return '(' + ddd + ') ' + resto.slice(0, 5) + '-' + resto.slice(5);
  }

  /* ---------------- Datas ---------------- */

  function dataValida(dia, mes, ano) {
    if (!(ano >= 1900 && ano <= 2999) || mes < 1 || mes > 12 || dia < 1) return null;
    var diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    if (dia > diasNoMes) return null;
    return { dia: dia, mes: mes, ano: ano };
  }

  /* Aceita "dd/mm/aaaa" (também com "-" ou ".") e "aaaa-mm-dd". */
  function interpretarData(valor) {
    var texto = String(valor == null ? '' : valor).trim();
    var br = /^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4})$/.exec(texto);
    if (br) return dataValida(Number(br[1]), Number(br[2]), Number(br[3]));
    var iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    if (iso) return dataValida(Number(iso[3]), Number(iso[2]), Number(iso[1]));
    return null;
  }

  function formatarData(valor) {
    var d = somenteDigitos(valor).slice(0, 8);
    if (d.length <= 2) return d;
    if (d.length <= 4) return d.slice(0, 2) + '/' + d.slice(2);
    return d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4);
  }

  function doisDigitos(n) { return (n < 10 ? '0' : '') + n; }

  function dataParaTexto(data) {
    return doisDigitos(data.dia) + '/' + doisDigitos(data.mes) + '/' + data.ano;
  }

  /* Idade completa em "referencia" (os dois no formato {dia, mes, ano}). */
  function calcularIdade(nascimento, referencia) {
    var idade = referencia.ano - nascimento.ano;
    if (referencia.mes < nascimento.mes || (referencia.mes === nascimento.mes && referencia.dia < nascimento.dia)) idade--;
    return idade;
  }

  /* ---------------- Contexto das regras condicionais ---------------- */

  function encontrarPorPapel(perguntas, papel) {
    for (var i = 0; i < perguntas.length; i++) if (perguntas[i].papel === papel) return perguntas[i];
    return null;
  }

  /*
   * Reúne o que as regras precisam saber além da própria resposta: a data de hoje,
   * a faixa de idade do edital e se o candidato é menor de 18 anos.
   */
  function montarContexto(perguntas, respostas, hoje, publico) {
    publico = publico || {};
    var contexto = {
      hoje: hoje,
      idadeMinima: publico.idadeMinima,
      idadeMaxima: publico.idadeMaxima,
      idade: null,
      menorDeIdade: false
    };
    var perguntaNascimento = encontrarPorPapel(perguntas, 'nascimento');
    if (perguntaNascimento && hoje) {
      var nascimento = interpretarData(respostas[perguntaNascimento.id]);
      if (nascimento) {
        contexto.idade = calcularIdade(nascimento, hoje);
        contexto.menorDeIdade = contexto.idade >= 0 && contexto.idade < 18;
      }
    }
    return contexto;
  }

  function perguntaVisivel(pergunta, contexto) {
    var regra = pergunta.mostrarSe;
    if (!regra) return true;
    if (Object.prototype.hasOwnProperty.call(regra, 'menorDeIdade')) {
      return Boolean(contexto && contexto.menorDeIdade) === Boolean(regra.menorDeIdade);
    }
    return true;
  }

  /* Perguntas que recebem resposta (o bloco informativo do PIX não recebe). */
  function perguntaRespondivel(pergunta) {
    return pergunta.tipo !== 'pix';
  }

  /*
   * Opções marcadas numa pergunta de várias respostas ("multipla"), sem repetir.
   * Aceita também um texto só, como o rascunho de quando a pergunta tinha uma resposta.
   */
  function listaDeEscolhas(valor) {
    var itens = Array.isArray(valor) ? valor : [valor];
    var lista = [];
    itens.forEach(function (item) {
      var texto = limparTexto(item);
      if (texto && lista.indexOf(texto) === -1) lista.push(texto);
    });
    return lista;
  }

  function ehOutro(pergunta, texto) {
    return Boolean(pergunta.permiteOutro) && texto.indexOf(PREFIXO_OUTRO.trim()) === 0 && (pergunta.opcoes || []).indexOf(texto) === -1;
  }

  /* Confere uma opção marcada: uma das opções da pergunta ou "Outro: ..." com o texto da pessoa. */
  function erroNaOpcao(pergunta, texto) {
    if (ehOutro(pergunta, texto)) {
      var outro = limparTexto(texto.slice(PREFIXO_OUTRO.trim().length));
      if (!outro) return 'Escreva sua resposta no campo “Outro”.';
      if (outro.length > LIMITE_OUTRO) return 'Use no máximo ' + LIMITE_OUTRO + ' caracteres.';
      return '';
    }
    if ((pergunta.opcoes || []).indexOf(texto) === -1) return 'Escolha uma das opções.';
    return '';
  }

  /* ---------------- Quem indicou ---------------- */

  function conjunto(texto) {
    return texto.split(' ').reduce(function (mapa, palavra) {
      mapa[palavra] = true;
      return mapa;
    }, {});
  }

  /*
   * Palavras que, sozinhas, indicam que não houve indicação de uma pessoa
   * ("Não", "Ninguém, vim pelo Instagram", "Não se aplica"...). Se a resposta tiver
   * qualquer outra palavra, ela é tratada como nome: na planilha, vai para Indicações Gerais
   * (apps-script/Roteamento.js). Por isso a lista não tem palavras como "amigo" ou "mãe":
   * quem foi indicado por um amigo foi indicado por alguém de fora da diretoria.
   */
  var PALAVRAS_SEM_INDICACAO = conjunto(
    'nao n na nd nda sem nenhum nenhuma ninguem nada nulo null none no nope vazio ' +
    'indicacao indicacoes indicado indicada indicou indicaram recebi tive tenho teve houve possuo ha aplica ' +
    'fui foi me mim eu se por pela pelo pelas pelos de da do das dos um uma o a os as e ou em no nos nas num numa com ' +
    'sobre atraves ja nunca ainda apenas so somente x xx xxx ok s sim conta propria proprio minha meu vontade interesse ' +
    'sei lembro recordo prefiro informar dizer responder quero quis decidi interessei mesmo mesma ' +
    'instagram insta ig linkedin whatsapp whats zap wpp telegram site internet google facebook face tiktok youtube twitter ' +
    'email mail redes rede sociais social perfil pagina ifl jovem bh belo horizonte experience evento eventos palestra ' +
    'escola faculdade universidade colegio comunidade grupo anuncio propaganda divulgacao panfleto cartaz ' +
    'post posts publicacao story stories pesquisa pesquisei vi vim veio achei encontrei soube descobri sabendo fiquei ' +
    'conheci conheco procurei acompanho sigo seguidor seguidora sozinho sozinha'
  );

  /* Quem começa assim está dizendo que não houve indicação ou que não sabe o nome. */
  var NEGATIVAS = conjunto('nao n nenhum nenhuma ninguem sem nunca nada');

  /* Também não são nome, mas falam de alguém: em "Professor Carlos" e "O Carlos me falou", o nome é só "Carlos". */
  var PALAVRAS_SEM_NOME = conjunto(
    'que quem ele ela amigo amiga amigos amigas colega colegas professor professora prof dr dra sr sra seu dona ' +
    'diretor diretora presidente associado associada membro ex conselheiro conselheira ' +
    'falou contou disse chamou convidou apresentou recomendou comentou mandou passou para pra processo seletivo ' +
    'mais mas tambem entre outro outra outros outras'
  );

  /* Ligam o nome ao sobrenome, como em "Maria da Silva". */
  var LIGACOES = conjunto('de da do das dos');

  /* "Júlia D'Ávila" vira "julia d'avila". */
  function semAcento(texto) {
    return String(texto == null ? '' : texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function palavrasDe(texto) {
    return semAcento(texto).match(/[a-z]+/g) || [];
  }

  /* Resposta em branco, ou só com palavras que não são nome. */
  function semIndicacao(texto) {
    return palavrasDe(texto).every(function (palavra) { return PALAVRAS_SEM_INDICACAO[palavra] === true; });
  }

  function podeSerNome(palavra, indice, palavras, conhecidos) {
    if (conhecidos && conhecidos[palavra] === true) return true;
    if (palavra === 'belo') return palavras[indice + 1] !== 'horizonte'; /* "Belo" também é sobrenome */
    if (palavras[indice - 1] === 'meu' || palavras[indice - 1] === 'minha') return false; /* "minha prima" */
    return PALAVRAS_SEM_INDICACAO[palavra] !== true && PALAVRAS_SEM_NOME[palavra] !== true;
  }

  /*
   * As pessoas citadas numa resposta, cada uma com as palavras do nome dela, sem "de", "da" e iniciais:
   * "Fui indicada pela Maria da Silva e pelo João" vira [["maria", "silva"], ["joao"]].
   * Separam uma pessoa da outra: vírgula, quebra de linha, "e" e as palavras que não são nome.
   * "conhecidos" (opcional) marca palavras que são nome mesmo estando nas listas acima.
   */
  function nomesCitados(texto, conhecidos) {
    var pessoas = [];
    semAcento(texto)
      .replace(/[^\S\r\n]+/g, ' ')
      .replace(/([a-z]{3})\./g, '$1,') /* ponto final separa; o de "J. Silva" e "Dr. João", não */
      .split(/[^a-z .'’`´-]+| - | e /)
      .forEach(function (trecho) {
        var nome = [];
        palavrasDe(trecho).forEach(function (palavra, indice, palavras) {
          if (palavra.length === 1 || LIGACOES[palavra] === true) return;
          if (podeSerNome(palavra, indice, palavras, conhecidos)) {
            nome.push(palavra);
          } else if (nome.length) {
            pessoas.push(nome);
            nome = [];
          }
        });
        if (nome.length) pessoas.push(nome);
      });
    return pessoas;
  }

  /*
   * O formulário pede o nome completo de quem indicou: ao menos uma das pessoas citadas precisa
   * ter nome e sobrenome. Só o site cobra isso, enquanto a pessoa preenche (formulario.js). A
   * planilha aceita a resposta como vier e usa o sobrenome para escolher a aba.
   */
  function erroNaIndicacao(texto) {
    if (semIndicacao(texto) || NEGATIVAS[palavrasDe(texto)[0]] === true) return '';
    var completo = nomesCitados(texto).some(function (nome) { return nome.length > 1; });
    return completo ? '' : 'Informe o nome e o sobrenome de quem indicou você. Se não houve indicação, deixe em branco.';
  }

  /* ---------------- Validação de uma resposta ---------------- */

  /*
   * Devolve a mensagem de erro para mostrar ao candidato, ou '' se a resposta estiver certa.
   * Formato das respostas: texto para quase tudo, true/false para "aceite",
   * e para "escolha" o texto da opção ou "Outro: ..." quando a pessoa escreve a própria resposta
   * (nas de várias respostas, "multipla", uma lista desses textos).
   * O anexo (tipo "arquivo") é conferido à parte, em validarArquivo.
   */
  function validarResposta(pergunta, valor, contexto) {
    contexto = contexto || {};
    var obrigatoria = Boolean(pergunta.obrigatoria);
    var tipo = pergunta.tipo;

    if (tipo === 'aceite') {
      if (obrigatoria && valor !== true) return 'Para continuar, marque esta declaração.';
      return '';
    }

    if (tipo === 'escolha' && pergunta.multipla) {
      var marcadas = listaDeEscolhas(valor);
      if (!marcadas.length) return obrigatoria ? 'Marque ao menos uma opção.' : '';
      var outros = 0;
      for (var i = 0; i < marcadas.length; i++) {
        var erro = erroNaOpcao(pergunta, marcadas[i]);
        if (erro) return erro;
        if (ehOutro(pergunta, marcadas[i])) outros++;
      }
      return outros > 1 ? 'Escolha uma das opções.' : '';
    }

    var texto = limparTexto(valor);

    if (tipo === 'escolha') {
      if (!texto) return obrigatoria ? 'Escolha uma opção.' : '';
      return erroNaOpcao(pergunta, texto);
    }

    if (!texto) return obrigatoria ? 'Responda esta pergunta.' : '';

    var limite = limiteDe(pergunta);
    if (texto.length > limite) return 'Use no máximo ' + limite + ' caracteres.';

    if (tipo === 'email' && !validarEmail(texto)) return 'Informe um e-mail válido, como nome@exemplo.com.';
    if (tipo === 'telefone' && !validarTelefone(texto)) return 'Informe um número com DDD, como (31) 99999-9999.';
    if (tipo === 'cpf' && !validarCPF(texto)) return 'CPF inválido. Confira os 11 números.';

    if (tipo === 'data') {
      var data = interpretarData(texto);
      if (!data) return 'Informe uma data válida, no formato dd/mm/aaaa.';
      if (pergunta.papel === 'nascimento' && contexto.hoje) {
        var idade = calcularIdade(data, contexto.hoje);
        if (idade < 0 || idade > 120) return 'Confira a data de nascimento.';
        var minima = contexto.idadeMinima;
        var maxima = contexto.idadeMaxima;
        if ((minima != null && idade < minima) || (maxima != null && idade > maxima)) {
          return 'O Processo Seletivo é destinado a jovens de ' + minima + ' a ' + maxima +
            ' anos, conforme o edital. Pela data informada, você tem ' + idade + (idade === 1 ? ' ano.' : ' anos.');
        }
      }
    }
    return '';
  }

  /* Deixa a resposta no formato em que ela vai para a planilha. */
  function normalizarResposta(pergunta, valor) {
    var tipo = pergunta.tipo;
    if (tipo === 'aceite') return valor === true ? 'Sim' : 'Não';
    if (tipo === 'escolha' && pergunta.multipla) {
      /* Como o Google Forms grava caixas de seleção: "A, B", na ordem das opções, com "Outro" no fim. */
      var marcadas = listaDeEscolhas(valor);
      var opcoes = pergunta.opcoes || [];
      var emOrdem = opcoes.filter(function (opcao) { return marcadas.indexOf(opcao) !== -1; });
      marcadas.forEach(function (item) { if (opcoes.indexOf(item) === -1) emOrdem.push(item); });
      return emOrdem.join(', ');
    }
    var texto = limparTexto(valor);
    if (!texto) return '';
    if (tipo === 'email') return normalizarEmail(texto);
    if (tipo === 'telefone') return formatarTelefone(normalizarTelefone(texto));
    if (tipo === 'cpf') return formatarCPF(texto);
    if (tipo === 'data') {
      var data = interpretarData(texto);
      return data ? dataParaTexto(data) : texto;
    }
    return texto;
  }

  /* ---------------- Anexo ---------------- */

  /* Extensão padronizada (jpg, png, webp, heic, heif ou pdf), ou '' se o tipo não for aceito. */
  function extensaoAceita(tipo, nome) {
    var porTipo = TIPOS_ARQUIVO[String(tipo || '').toLowerCase()];
    if (porTipo) return porTipo;
    var partes = String(nome || '').toLowerCase().split('.');
    if (partes.length < 2) return '';
    return EXTENSOES_ARQUIVO[partes.pop()] || '';
  }

  function validarArquivo(arquivo, limiteBytes) {
    if (!arquivo) return 'Anexe o comprovante de pagamento.';
    if (!extensaoAceita(arquivo.tipo, arquivo.nome)) return 'Envie uma imagem (JPG, PNG, WEBP ou HEIC) ou um PDF.';
    if (!arquivo.tamanho) return 'O arquivo parece estar vazio. Escolha outro.';
    if (limiteBytes && arquivo.tamanho > limiteBytes) {
      return 'O arquivo tem mais de ' + Math.round(limiteBytes / 1048576) + ' MB. Envie um print do comprovante.';
    }
    return '';
  }

  /*
   * Confere os primeiros bytes do arquivo para saber se ele é mesmo uma imagem ou um PDF.
   * Aceita bytes com sinal (como o Apps Script entrega) ou sem sinal.
   */
  function detectarTipoPorConteudo(bytes) {
    var b = [];
    for (var i = 0; i < Math.min(bytes.length, 16); i++) b.push(bytes[i] & 0xFF);
    function texto(inicio, fim) {
      var s = '';
      for (var j = inicio; j < fim && j < b.length; j++) s += String.fromCharCode(b[j]);
      return s;
    }
    if (texto(0, 4) === '%PDF') return 'pdf';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpg';
    if (b[0] === 0x89 && texto(1, 4) === 'PNG') return 'png';
    if (texto(0, 4) === 'RIFF' && texto(8, 12) === 'WEBP') return 'webp';
    if (texto(4, 8) === 'ftyp') {
      var marca = texto(8, 12);
      if (/^(heic|heix|hevc|hevx|heim|heis)$/.test(marca)) return 'heic';
      if (/^(mif1|msf1|avif)$/.test(marca)) return 'heif';
    }
    return '';
  }

  return {
    LIMITE_TEXTO_CURTO: LIMITE_TEXTO_CURTO,
    LIMITE_TEXTO_LONGO: LIMITE_TEXTO_LONGO,
    LIMITE_OUTRO: LIMITE_OUTRO,
    PREFIXO_OUTRO: PREFIXO_OUTRO,
    somenteDigitos: somenteDigitos,
    limparTexto: limparTexto,
    limiteDe: limiteDe,
    validarCPF: validarCPF,
    formatarCPF: formatarCPF,
    normalizarEmail: normalizarEmail,
    validarEmail: validarEmail,
    sugerirEmail: sugerirEmail,
    normalizarTelefone: normalizarTelefone,
    validarTelefone: validarTelefone,
    formatarTelefone: formatarTelefone,
    interpretarData: interpretarData,
    formatarData: formatarData,
    dataParaTexto: dataParaTexto,
    calcularIdade: calcularIdade,
    encontrarPorPapel: encontrarPorPapel,
    montarContexto: montarContexto,
    perguntaVisivel: perguntaVisivel,
    perguntaRespondivel: perguntaRespondivel,
    listaDeEscolhas: listaDeEscolhas,
    validarResposta: validarResposta,
    semIndicacao: semIndicacao,
    nomesCitados: nomesCitados,
    erroNaIndicacao: erroNaIndicacao,
    normalizarResposta: normalizarResposta,
    extensaoAceita: extensaoAceita,
    validarArquivo: validarArquivo,
    detectarTipoPorConteudo: detectarTipoPorConteudo
  };
});
