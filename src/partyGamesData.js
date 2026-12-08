'use strict';

// =====================================================================
// BANCO DE CONTEÚDOS PARA JOGOS MULTIPLAYER DO EXIT 8
// =====================================================================

const QUEM_E_MAIS_PROVAVEL = [
  // Categoria: Caos & Micos
  { category: 'Caos & Micos', question: 'Quem é mais provável de ser preso por engano numa viagem internacional?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de tropeçar no próprio pé e fingir que estava a dançar?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de mandar mensagem para o chefe a pensar que era o melhor amigo?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de esquecer onde estacionou o carro e entrar em pânico?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de rir numa situação extremamente séria ou funeral?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de mandar áudio de 10 minutos sem dizer nada com jeito?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de responder a um print no próprio grupo de onde tirou o print?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de se queimar com comida quente porque não conseguiu esperar?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de passar vergonha num karaoke com toda a convicção do mundo?' },
  { category: 'Caos & Micos', question: 'Quem é mais provável de quebrar um copo numa festa e culpar o chão?' },

  // Categoria: Sobrevivência & Apocalipse
  { category: 'Sobrevivência', question: 'Quem sobreviveria menos tempo num apocalipse zombie?' },
  { category: 'Sobrevivência', question: 'Quem seria a primeira pessoa a ser sacrificada pelo grupo numa ilha deserta?' },
  { category: 'Sobrevivência', question: 'Quem acidentalmente comeria uma planta venenosa na selva achando que era tempero?' },
  { category: 'Sobrevivência', question: 'Quem trairia os amigos por um prato de comida quente num cenário pós-apocalíptico?' },
  { category: 'Sobrevivência', question: 'Quem entraria numa casa assombrada primeiro só por teimosia?' },
  { category: 'Sobrevivência', question: 'Quem começaria a negociar com os zombies em vez de fugir?' },
  { category: 'Sobrevivência', question: 'Quem ficaria sem bateria no telemóvel no momento exato em que precisava chamar socorro?' },

  // Categoria: Riqueza & Sucesso
  { category: 'Riqueza & Sucesso', question: 'Quem é mais provável de ficar milionário com uma ideia completamente absurda?' },
  { category: 'Riqueza & Sucesso', question: 'Quem é mais provável de gastar todo o salário no primeiro dia do mês com futilidades?' },
  { category: 'Riqueza & Sucesso', question: 'Quem é mais provável de comprar algo caríssimo e depois comer pão com manteiga o mês todo?' },
  { category: 'Riqueza & Sucesso', question: 'Quem é mais provável de esquecer que comprou uma assinatura e pagar durante 3 anos à toa?' },
  { category: 'Riqueza & Sucesso', question: 'Quem é mais provável de virar político famoso e prometer férias de 6 meses?' },
  { category: 'Riqueza & Sucesso', question: 'Quem é mais provável de inventar uma desculpa inacreditável para faltar ao trabalho e ser apanhado?' },

  // Categoria: Amor & Relações
  { category: 'Amor & Relações', question: 'Quem é mais provável de se apaixonar por alguém depois de uma simples troca de olhares no autocarro?' },
  { category: 'Amor & Relações', question: 'Quem é mais provável de voltar com o/a ex pela 7ª vez achando que agora vai ser diferente?' },
  { category: 'Amor & Relações', question: 'Quem é mais provável de mandar mensagem de madrugada e arrepender-se 3 segundos depois?' },
  { category: 'Amor & Relações', question: 'Quem é mais provável de stalkear a vida inteira de alguém até descobrir o nome do cão da infância?' },
  { category: 'Amor & Relações', question: 'Quem é mais provável de casar em Las Vegas de repente com alguém que conheceu há 2 dias?' },
  { category: 'Amor & Relações', question: 'Quem é mais provável de esquecer a data de aniversário de namoro ou casamento?' },

  // Categoria: Loucura & Vida Diária
  { category: 'Vida Diária', question: 'Quem é mais provável de passar 4 horas seguidas a ver vídeos inúteis às 3 da manhã?' },
  { category: 'Vida Diária', question: 'Quem é mais provável de adotar 10 gatos de rua sem ter espaço em casa?' },
  { category: 'Vida Diária', question: 'Quem é mais provável de fingir que está a falar ao telefone só para não cumprimentar alguém na rua?' },
  { category: 'Vida Diária', question: 'Quem é mais provável de perder a chave de casa enquanto está com ela na mão?' },
  { category: 'Vida Diária', question: 'Quem é mais provável de adormecer no cinema depois de pagar o bilhete mais caro?' },
  { category: 'Vida Diária', question: 'Quem é mais provável de mandar mensagem no grupo errado e entrar em modo desespero?' }
];

const VERDADE_OU_DESAFIO = {
  verdades: {
    facil: [
      'Qual foi o último filme ou série que te fez chorar?',
      'Qual é o teu talento secreto que quase ninguém no grupo conhece?',
      'Qual foi a coisa mais engraçada ou embaraçosa que te aconteceu na escola?',
      'Se pudesses viajar para qualquer país amanhã com tudo pago, para onde irias?',
      'Qual é a comida que toda a gente adora mas tu detestas?',
      'Qual é a mania mais estranha que tens quando estás sozinho em casa?',
      'Já fingiste estar doente para não ir a um compromisso? Conta como foi.',
      'Qual é a música vergonhosa que adoras ouvir no volume máximo?'
    ],
    medio: [
      'Qual foi a mentira mais descarada que já disseste e que funcionou perfeitamente?',
      'Já enviaste uma mensagem ousada ou comprometedora para a pessoa errada? O que aconteceu?',
      'Quem deste grupo levarias para uma ilha deserta e quem deixarias para trás?',
      'Qual foi o pior presente que já recebeste e o que fizeste com ele?',
      'Já alguma vez espreitaste as mensagens no telemóvel de outra pessoa escondido?',
      'Qual foi a compra mais inútil que já fizeste na vida e de que te arrependes até hoje?',
      'Se tivesses de trocar de vida com alguém deste grupo durante uma semana, com quem trocarias?',
      'Qual é o maior mico que já passaste em público que te dá vergonha só de lembrar?'
    ],
    dificil: [
      'Qual é o teu segredo mais bem guardado que se fosse revelado te deixaria sem palavras?',
      'Já tiveste um crush secreto por alguém que nunca teve a mínima ideia? Quem era?',
      'Qual foi a maior loucura que já fizeste por paixão ou teimosia?',
      'Se fosses obrigado a apagar todas as redes sociais ou cortar o contacto com o teu melhor amigo por 1 ano, qual escolhias?',
      'Qual foi o boato mais bizarro que já espalharam sobre ti ou que tu já ouviste?',
      'Já te arrependeste amargamente de ter terminado ou de não ter começado um relacionamento?',
      'Qual é a coisa mais imatura que ainda fazes com frequência?'
    ]
  },
  desafios: {
    facil: [
      'Envia um áudio de 5 segundos imitando um animal à tua escolha.',
      'Escreve uma frase romântica exagerada dedicada à última pessoa que falou no grupo.',
      'Usa apenas emojis nas próximas 3 mensagens que enviares no grupo.',
      'Grava ou escreve uma mensagem a apresentar o EXIT 8 como se fosses um repórter de rádio.',
      'Diz três elogios sinceros e criativos a três pessoas diferentes do grupo.',
      'Muda o teu recado/status do WhatsApp para "Sou fã número 1 do EXIT 8" durante 10 minutos.'
    ],
    medio: [
      'Envia um áudio cantando o refrão de uma música popular como se estivesses a chorar de emoção.',
      'Faz uma rima bem elaborada rimando o nome de dois membros deste grupo.',
      'Conta uma piada tão sem graça que se torne engraçada pelo silêncio.',
      'Escreve uma declaração de amor dramática de novela para o robô EXIT 8.',
      'Envia uma foto de uma careta engraçada no grupo agora.',
      'Diga no grupo qual membro tem a voz ou as mensagens mais engraçadas e justifique.'
    ],
    dificil: [
      'Envia um áudio imitando um apresentador de leilão vendendo um dos membros do grupo.',
      'Liga para alguém e pergunta seriamente se ela tem girafas para alugar (ou envia áudio a simular).',
      'Conta em detalhes a maior vergonha amorosa da tua vida num áudio sem cortes.',
      'Escreve um texto de desculpas poético pedindo perdão por algo bobo que tenhas feito hoje.',
      'Canta os parabéns em tom lírico de ópera num áudio de 15 segundos para o grupo.'
    ]
  }
};

const PALAVRAS_PROIBIDAS = [
  { theme: 'Cotidiano', words: ['sim', 'não', 'hoje', 'amanhã', 'casa', 'bom', 'bot', 'falar', 'tempo', 'coisa'] },
  { theme: 'Internet & WhatsApp', words: ['grupo', 'mensagem', 'áudio', 'jogo', 'moedas', 'dinheiro', 'amigo', 'foto', 'ver', 'quem'] },
  { theme: 'Comida & Bebida', words: ['água', 'café', 'pão', 'carne', 'arroz', 'peixe', 'doce', 'comer', 'fome', 'mesa'] },
  { theme: 'Ações Comuns', words: ['sair', 'entrar', 'fazer', 'ir', 'ver', 'dar', 'ter', 'querer', 'estar', 'dizer'] }
];

const TEMAS_IMPOSTOR = [
  { theme: 'Lugares', normal: 'Praia', decoy: 'Piscina', cluesExample: 'Tem areia, ondas, protetor solar' },
  { theme: 'Lugares', normal: 'Cinema', decoy: 'Teatro', cluesExample: 'Pipocas, ecrã gigante, escuro' },
  { theme: 'Lugares', normal: 'Hospital', decoy: 'Farmácia', cluesExample: 'Médicos, emergência, ambulância' },
  { theme: 'Lugares', normal: 'Aeroporto', decoy: 'Estação de Comboios', cluesExample: 'Bagagens, passaporte, voos' },
  { theme: 'Lugares', normal: 'Supermercado', decoy: 'Feira', cluesExample: 'Carrinho, caixas, prateleiras' },
  { theme: 'Lugares', normal: 'Restaurante', decoy: 'Lanchonete', cluesExample: 'Ementa, garçom, conta' },
  { theme: 'Transportes', normal: 'Avião', decoy: 'Helicóptero', cluesExample: 'Asas, altitude, pista' },
  { theme: 'Transportes', normal: 'Submarino', decoy: 'Navio', cluesExample: 'Profundidade, oceano, periscópio' },
  { theme: 'Transportes', normal: 'Bicicleta', decoy: 'Mota', cluesExample: 'Pedais, corrente, duas rodas' },
  { theme: 'Objetos', normal: 'Telemóvel', decoy: 'Computador', cluesExample: 'Bolso, ecrã tátil, chamadas' },
  { theme: 'Objetos', normal: 'Relógio', decoy: 'Despertador', cluesExample: 'Pulso, ponteiros, horas' },
  { theme: 'Objetos', normal: 'Guarda-chuva', decoy: 'Capa de chuva', cluesExample: 'Abre e fecha, tempestade, molhado' },
  { theme: 'Animais', normal: 'Leão', decoy: 'Tigre', cluesExample: 'Juba, savana, rei da selva' },
  { theme: 'Animais', normal: 'Golfinho', decoy: 'Tubarão', cluesExample: 'Inteligente, saltos, mar' },
  { theme: 'Profissões', normal: 'Bombeiro', decoy: 'Polícia', cluesExample: 'Fogo, mangueira, sirene vermelha' },
  { theme: 'Profissões', normal: 'Astronauta', decoy: 'Piloto', cluesExample: 'Espaço, gravidade zero, fato espacial' },
  { theme: 'Alimentos', normal: 'Pizza', decoy: 'Hambúrguer', cluesExample: 'Queijo fatias forno redonda' },
  { theme: 'Alimentos', normal: 'Sorvete', decoy: 'Açaí', cluesExample: 'Gelado, verão, bola casquinha' }
];

const RESPONDE_PRIMEIRO_QUESTOES = [
  // Enigmas & Lógica
  {
    category: 'Enigma',
    question: 'O que é que quanto mais se tira, maior fica?',
    answers: ['buraco', 'o buraco', 'cova'],
    hint: 'Pensa numa escavação...'
  },
  {
    category: 'Enigma',
    question: 'O que é que tem dentes mas não morde, e ajuda a arrumar o cabelo?',
    answers: ['pente', 'o pente'],
    hint: 'Usas em frente ao espelho...'
  },
  {
    category: 'Enigma',
    question: 'O que é que sobe quando a chuva desce?',
    answers: ['guarda-chuva', 'guardachuva', 'o guarda-chuva', 'sombrinha'],
    hint: 'Abre-se para te proteger...'
  },
  {
    category: 'Enigma',
    question: 'O que é que pertence a ti, mas os outros usam muito mais do que tu?',
    answers: ['nome', 'o teu nome', 'meu nome', 'o nome'],
    hint: 'Chamam-te por ele...'
  },
  {
    category: 'Enigma',
    question: 'O que é que tem cidades sem casas, florestas sem árvores e rios sem água?',
    answers: ['mapa', 'o mapa'],
    hint: 'Guia de navegação...'
  },
  {
    category: 'Enigma',
    question: 'O que é que passa a vida a correr e nunca sai da cama?',
    answers: ['rio', 'o rio'],
    hint: 'Desagua no mar...'
  },
  {
    category: 'Enigma',
    question: 'O que é que dá muitas voltas e não sai do lugar?',
    answers: ['relogio', 'relógio', 'o relogio', 'o relógio'],
    hint: 'Marca as horas...'
  },
  {
    category: 'Matemática Rápida',
    question: 'Quanto é 15 × 4 + 10?',
    answers: ['70'],
    hint: '60 + 10...'
  },
  {
    category: 'Matemática Rápida',
    question: 'Quanto é metade de 250?',
    answers: ['125'],
    hint: '250 a dividir por 2...'
  },
  {
    category: 'Matemática Rápida',
    question: 'Se um comboio elétrico viaja para o Norte a 100 km/h, para que lado vai o fumo?',
    answers: ['nenhum', 'nao tem fumo', 'não tem fumo', 'nenhum lado', 'comboio eletrico nao tem fumo', 'comboio elétrico não tem fumo'],
    hint: 'Presta atenção ao tipo de comboio...'
  },
  {
    category: 'Palavra Embaralhada',
    question: 'Desembaralha a palavra: *A-P-O-S-M-A-T-O-R*',
    answers: ['astronauta', 'aeroporto', 'motorista', 'pastor'], // placeholder valid logic
    hint: 'Dica: Começa com A...'
  },
  {
    category: 'Cultura & Reflexo',
    question: 'Qual é a capital de Angola?',
    answers: ['luanda'],
    hint: 'Cidade portuária atlântica...'
  },
  {
    category: 'Cultura & Reflexo',
    question: 'Quantos segundos tem um minuto e meio?',
    answers: ['90', '90 segundos'],
    hint: '60 + 30...'
  },
  {
    category: 'Cultura & Reflexo',
    question: 'Qual é o nome da substância verde responsável pela fotossíntese nas plantas?',
    answers: ['clorofila', 'a clorofila'],
    hint: 'Começa por Cloro...'
  },
  {
    category: 'Cultura & Reflexo',
    question: 'Qual é o planeta mais próximo do Sol no Sistema Solar?',
    answers: ['mercurio', 'mercúrio'],
    hint: 'Planeta pequeno e rochoso...'
  },
  {
    category: 'Cultura & Reflexo',
    question: 'Quantos lados tem um hexágono?',
    answers: ['6', 'seis'],
    hint: 'Mais que o pentágono...'
  }
];

const MAFIA_CONFIG = {
  roles: {
    MAFIA: {
      name: 'Mafioso',
      icon: '🔫',
      team: 'mafia',
      desc: 'Acorda à noite e escolhe uma vítima para eliminar em silêncio.'
    },
    DETECTIVE: {
      name: 'Detetive',
      icon: '🔍',
      team: 'town',
      desc: 'Investiga um suspeito à noite no privado para descobrir se é Mafioso.'
    },
    DOCTOR: {
      name: 'Médico',
      icon: '💉',
      team: 'town',
      desc: 'Escolhe um jogador à noite no privado para proteger contra atentados.'
    },
    CITIZEN: {
      name: 'Cidadão',
      icon: '🧑‍🌾',
      team: 'town',
      desc: 'Dorme à noite. Durante o dia, usa a lógica para identificar e linchar os mafiosos.'
    }
  },
  narratives: {
    nightStart: '🌙 *A NOITE CAIU SOBRE A CIDADE DO EXIT 8...*\nTodos os cidadãos fecham os olhos e dormem em silêncio.\nOs papéis especiais receberam instruções secretas no privado do bot!',
    dayStartPeaceful: '☀️ *O SOL NASCEU! O DIA COMEÇOU!*\nOs cidadãos acordam e respiram de alívio: *Ninguém morreu esta noite!* O médico trabalhou bem ou a máfia falhou o alvo.',
    dayStartKill: (victimName) => `☀️ *O SOL NASCEU COM UMA TRAGÉDIA!*\nDurante a calada da noite, a Máfia atacou...\n☠️ *${victimName}* foi encontrado sem vida no chão da praça central!`,
    votingTime: '⚖️ *TRIBUNAL DO POVO ABERTO!*\nOs cidadãos têm 45 segundos para acusar e votar no jogador que consideram ser o MAFIOSO.\nPara votar, usem: *!votar @jogador* ou *!votar <número>*!',
    eliminationVote: (name, role) => `⚖️ *O POVO DECIDIU O LINCHAMENTO!*\nO suspeito *${name}* foi executado na forca da praça!\nA sua identidade secreta era: *${role.icon} ${role.name}*!`
  }
};

module.exports = {
  QUEM_E_MAIS_PROVAVEL,
  VERDADE_OU_DESAFIO,
  PALAVRAS_PROIBIDAS,
  TEMAS_IMPOSTOR,
  RESPONDE_PRIMEIRO_QUESTOES,
  MAFIA_CONFIG
};
