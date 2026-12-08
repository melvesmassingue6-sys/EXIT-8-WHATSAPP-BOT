// src/isekai.js - Motor do Modo Isekai RPG para o EXIT 8
const db = require('./store');

// 1. Classes e atributos base
const CLASSES = {
  guerreiro: {
    id: 'guerreiro',
    name: 'Guerreiro',
    desc: 'Especialista em combate corpo a corpo, com alta vitalidade e defesa.',
    hp: 125,
    maxHp: 125,
    mp: 35,
    maxMp: 35,
    atk: 18,
    def: 16,
    agi: 10,
    crit: 6.0,
    growth: { hp: 650, mp: 8, atk: 5, def: 5, agi: 2, crit: 0.4 }
  },
  mago: {
    id: 'mago',
    name: 'Mago',
    desc: 'Mestre das artes arcanas. Menor resistência física, mas imenso poder de ataque.',
    hp: 85,
    maxHp: 85,
    mp: 110,
    maxMp: 110,
    atk: 25,
    def: 8,
    agi: 12,
    crit: 8.0,
    growth: { hp: 500, mp: 25, atk: 7, def: 3, agi: 3, crit: 0.6 }
  },
  assassino: {
    id: 'assassino',
    name: 'Assassino',
    desc: 'Extremamente ágil e letal. Especialista em esquiva e golpes críticos fulminantes.',
    hp: 95,
    maxHp: 95,
    mp: 45,
    maxMp: 45,
    atk: 22,
    def: 10,
    agi: 22,
    crit: 18.0,
    growth: { hp: 520, mp: 10, atk: 6, def: 3, agi: 5, crit: 1.2 }
  },
  arqueiro: {
    id: 'arqueiro',
    name: 'Arqueiro',
    desc: 'Atirador de precisão à distância. Grande equilíbrio entre ataque rápido e esquiva.',
    hp: 100,
    maxHp: 100,
    mp: 50,
    maxMp: 50,
    atk: 20,
    def: 11,
    agi: 17,
    crit: 12.0,
    growth: { hp: 530, mp: 12, atk: 6, def: 4, agi: 4, crit: 0.8 }
  },
  paladino: {
    id: 'paladino',
    name: 'Paladino',
    desc: 'Cavaleiro sagrado abençoado. Muralha defensiva com capacidade de sustento.',
    hp: 135,
    maxHp: 135,
    mp: 60,
    maxMp: 60,
    atk: 16,
    def: 20,
    agi: 8,
    crit: 5.0,
    growth: { hp: 680, mp: 14, atk: 4, def: 6, agi: 2, crit: 0.3 }
  },
  berserker: {
    id: 'berserker',
    name: 'Berserker',
    desc: 'Guerreiro implacável. Sacrifica a sua defesa por uma fúria ofensiva devastadora.',
    hp: 115,
    maxHp: 115,
    mp: 25,
    maxMp: 25,
    atk: 27,
    def: 7,
    agi: 14,
    crit: 14.0,
    growth: { hp: 590, mp: 8, atk: 8, def: 2, agi: 3, crit: 1.0 }
  },
  necromante: {
    id: 'necromante',
    name: 'Necromante',
    desc: 'Mestre da morte e artes sombrias. Drena a essência vital e mana com feitiços arcanos.',
    hp: 90,
    maxHp: 90,
    mp: 120,
    maxMp: 120,
    atk: 24,
    def: 8,
    agi: 10,
    crit: 10.0,
    growth: { hp: 500, mp: 24, atk: 6, def: 3, agi: 2, crit: 0.7 }
  },
  monge: {
    id: 'monge',
    name: 'Monge',
    desc: 'Guerreiro marcial do espírito e chi. Grande agilidade, defesa corporal e socos devastadores.',
    hp: 120,
    maxHp: 120,
    mp: 50,
    maxMp: 50,
    atk: 21,
    def: 18,
    agi: 18,
    crit: 12.0,
    growth: { hp: 570, mp: 12, atk: 6, def: 5, agi: 4, crit: 0.8 }
  },
  bardo: {
    id: 'bardo',
    name: 'Bardo',
    desc: 'Menestrel arcano e mestre do ritmo. Equilibra canções mágicas e destreza de combate.',
    hp: 105,
    maxHp: 105,
    mp: 80,
    maxMp: 80,
    atk: 17,
    def: 12,
    agi: 15,
    crit: 8.0,
    growth: { hp: 520, mp: 18, atk: 5, def: 4, agi: 3, crit: 0.7 }
  },
  druida: {
    id: 'druida',
    name: 'Druida',
    desc: 'Guardião primordial da natureza. Harmoniza vida elevada com magias elementais e cura.',
    hp: 115,
    maxHp: 115,
    mp: 90,
    maxMp: 90,
    atk: 19,
    def: 14,
    agi: 12,
    crit: 7.0,
    growth: { hp: 560, mp: 20, atk: 5, def: 4, agi: 3, crit: 0.6 }
  },
  cavaleiro_runico: {
    id: 'cavaleiro_runico',
    name: 'Cavaleiro Rúnico',
    desc: 'Guerreiro abençoado com runas antigas. Fusão de armadura pesada com poder místico.',
    hp: 130,
    maxHp: 130,
    mp: 60,
    maxMp: 60,
    atk: 22,
    def: 19,
    agi: 11,
    crit: 9.0,
    growth: { hp: 660, mp: 15, atk: 6, def: 5, agi: 3, crit: 0.5 }
  }
};

// 2. Catálogo de Itens
const ITEMS = {
  // Armas Comuns e Intermediárias
  adaga_enferrujada: { id: 'adaga_enferrujada', name: 'Adaga Enferrujada', type: 'arma', rarity: 'Comum', atk: 5, agi: 3, price: 60, sellPrice: 25 },
  espada_ferro: { id: 'espada_ferro', name: 'Espada de Ferro Forjado', type: 'arma', rarity: 'Comum', atk: 11, def: 2, price: 130, sellPrice: 55 },
  cajado_aprendiz: { id: 'cajado_aprendiz', name: 'Cajado de Salgueiro Arcano', type: 'arma', rarity: 'Comum', atk: 13, maxMp: 20, price: 160, sellPrice: 70 },
  arco_cacador: { id: 'arco_cacador', name: 'Arco do Caçador', type: 'arma', rarity: 'Incomum', atk: 15, agi: 6, price: 270, sellPrice: 110 },
  arco_composto: { id: 'arco_composto', name: 'Arco Composto de Precisão', type: 'arma', rarity: 'Incomum', atk: 22, agi: 10, price: 450, sellPrice: 190 },
  machado_duplo: { id: 'machado_duplo', name: 'Machado Duplo de Batalha', type: 'arma', rarity: 'Incomum', atk: 24, def: 3, price: 420, sellPrice: 180 },
  machado_guerra: { id: 'machado_guerra', name: 'Machado de Guerra de Aço', type: 'arma', rarity: 'Raro', atk: 28, agi: -2, price: 650, sellPrice: 280 },
  lanca_trovao: { id: 'lanca_trovao', name: 'Lança Rúnica do Trovão', type: 'arma', rarity: 'Raro', atk: 33, agi: 8, price: 890, sellPrice: 380 },
  cajado_elemental: { id: 'cajado_elemental', name: 'Cajado dos Quatro Elementos', type: 'arma', rarity: 'Raro', atk: 32, maxMp: 55, price: 920, sellPrice: 400 },
  espada_aco_valiriano: { id: 'espada_aco_valiriano', name: 'Espada de Aço Valiriano', type: 'arma', rarity: 'Raro', atk: 36, crit: 7.0, price: 980, sellPrice: 430 },
  espada_runica: { id: 'espada_runica', name: 'Lâmina Rúnica Tempestuosa', type: 'arma', rarity: 'Épico', atk: 45, crit: 10.0, price: 1600, sellPrice: 700 },
  arco_elfico: { id: 'arco_elfico', name: 'Arco Élfico das Sombras', type: 'arma', rarity: 'Épico', atk: 40, agi: 16, price: 1500, sellPrice: 650 },
  espada_sagrada: { id: 'espada_sagrada', name: 'Excalibur da Alvorada', type: 'arma', rarity: 'Lendário', atk: 68, def: 22, maxHp: 50, price: 3800, sellPrice: 1700 },

  // Equipamentos Próprios das Novas Classes
  cajado_necromante: { id: 'cajado_necromante', name: 'Cajado Ósseo do Necromante', type: 'arma', rarity: 'Raro', atk: 35, maxMp: 65, price: 950, sellPrice: 410, classReq: 'necromante' },
  manoplas_monge: { id: 'manoplas_monge', name: 'Manoplas de Ferro Monásticas', type: 'arma', rarity: 'Raro', atk: 30, def: 10, agi: 12, price: 890, sellPrice: 390, classReq: 'monge' },
  alaude_bardo: { id: 'alaude_bardo', name: 'Alaúde Encantado do Bardo', type: 'arma', rarity: 'Raro', atk: 27, agi: 14, maxMp: 45, price: 870, sellPrice: 380, classReq: 'bardo' },
  totem_druida: { id: 'totem_druida', name: 'Totem Primordial da Selva', type: 'arma', rarity: 'Raro', atk: 31, maxHp: 60, maxMp: 50, price: 930, sellPrice: 400, classReq: 'druida' },
  espada_runica_cavaleiro: { id: 'espada_runica_cavaleiro', name: 'Montante Rúnico Encantado', type: 'arma', rarity: 'Raro', atk: 39, def: 14, maxMp: 30, price: 1050, sellPrice: 460, classReq: 'cavaleiro_runico' },

  // As 4 Espadas Lendárias Exclusivas de Dungeons (NUNCA VENDIDAS NA LOJA)
  lamina_vazio: { id: 'lamina_vazio', name: '🗡️ Lâmina do Vazio Cósmico', type: 'arma', rarity: 'Lendário', atk: 110, agi: 20, crit: 25.0, dungeonOnly: true, sellPrice: 4500 },
  furia_dragao: { id: 'furia_dragao', name: '🗡️ Fúria do Dragão Primordial', type: 'arma', rarity: 'Lendário', atk: 125, maxHp: 180, def: 25, dungeonOnly: true, sellPrice: 5000 },
  ceifadora_almas: { id: 'ceifadora_almas', name: '🗡️ Ceifadora de Almas Imortais', type: 'arma', rarity: 'Lendário', atk: 118, agi: 28, crit: 30.0, dungeonOnly: true, sellPrice: 4800 },
  soberana_luz: { id: 'soberana_luz', name: '🗡️ Soberana da Luz Sagrada', type: 'arma', rarity: 'Lendário', atk: 135, def: 45, maxHp: 120, crit: 18.0, dungeonOnly: true, sellPrice: 5500 },

  // As 4 Armas Míticas Exclusivas das Dungeons de 200 Andares (NUNCA VENDIDAS NA LOJA)
  foice_juizo_final: { id: 'foice_juizo_final', name: '🔱 Foice do Juízo Final Cósmico', type: 'arma', rarity: 'Mítico', atk: 220, crit: 35.0, maxHp: 150, dungeonOnly: true, sellPrice: 15000 },
  lamina_eclipse_infinito: { id: 'lamina_eclipse_infinito', name: '⚔️ Lâmina do Eclipse Infinito', type: 'arma', rarity: 'Mítico', atk: 240, agi: 45, crit: 25.0, dungeonOnly: true, sellPrice: 16000 },
  machado_tempo: { id: 'machado_tempo', name: '🪓 Machado da Destruição Temporal', type: 'arma', rarity: 'Mítico', atk: 260, def: 60, maxHp: 200, dungeonOnly: true, sellPrice: 18000 },
  montante_fogo_noturno: { id: 'montante_fogo_noturno', name: '🔥 Montante do Fogo Noturno', type: 'arma', rarity: 'Mítico', atk: 280, maxHp: 320, def: 40, dungeonOnly: true, sellPrice: 20000 },

  // Armaduras
  armadura_couro: { id: 'armadura_couro', name: 'Colete de Couro Batido', type: 'armadura', rarity: 'Comum', def: 7, maxHp: 25, price: 90, sellPrice: 40 },
  cota_malha: { id: 'cota_malha', name: 'Cota de Malha Reforçada', type: 'armadura', rarity: 'Incomum', def: 15, maxHp: 45, price: 280, sellPrice: 120 },
  armadura_placas: { id: 'armadura_placas', name: 'Armadura de Placas de Aço', type: 'armadura', rarity: 'Raro', def: 30, maxHp: 75, price: 780, sellPrice: 340 },
  armadura_titanio: { id: 'armadura_titanio', name: 'Armadura Forjada em Titânio', type: 'armadura', rarity: 'Raro', def: 40, maxHp: 110, price: 1150, sellPrice: 510 },
  manto_arcano: { id: 'manto_arcano', name: 'Manto Arcano Celestial', type: 'armadura', rarity: 'Épico', def: 24, maxMp: 80, atk: 14, price: 1400, sellPrice: 600 },
  armadura_dragao: { id: 'armadura_dragao', name: 'Armadura de Escamas de Dragão', type: 'armadura', rarity: 'Lendário', def: 58, maxHp: 160, price: 4200, sellPrice: 1900 },

  // Armaduras Próprias das Classes
  manto_sombrio: { id: 'manto_sombrio', name: 'Manto da Morte Noturna', type: 'armadura', rarity: 'Raro', def: 25, maxMp: 55, atk: 12, price: 820, sellPrice: 360, classReq: 'necromante' },
  faixa_chi: { id: 'faixa_chi', name: 'Faixa Espiritual do Chi', type: 'armadura', rarity: 'Raro', def: 24, agi: 12, maxHp: 50, price: 810, sellPrice: 350, classReq: 'monge' },
  gibao_trovador: { id: 'gibao_trovador', name: 'Gibão Acolchoado do Trovador', type: 'armadura', rarity: 'Raro', def: 22, agi: 15, maxHp: 40, price: 790, sellPrice: 340, classReq: 'bardo' },
  vestes_druidicas: { id: 'vestes_druidicas', name: 'Vestes de Folhas Encantadas', type: 'armadura', rarity: 'Raro', def: 26, maxHp: 70, maxMp: 30, price: 840, sellPrice: 370, classReq: 'druida' },
  placas_runicas: { id: 'placas_runicas', name: 'Armadura de Placas Rúnicas', type: 'armadura', rarity: 'Raro', def: 38, maxHp: 90, maxMp: 25, price: 990, sellPrice: 430, classReq: 'cavaleiro_runico' },

  // Escudos e Elmos
  escudo_madeira: { id: 'escudo_madeira', name: 'Broquel de Carvalho', type: 'escudo', rarity: 'Comum', def: 5, price: 55, sellPrice: 20 },
  elmo_guerreiro: { id: 'elmo_guerreiro', name: 'Elmo de Ferro Batido', type: 'escudo', rarity: 'Incomum', def: 10, maxHp: 30, price: 220, sellPrice: 95 },
  escudo_aco: { id: 'escudo_aco', name: 'Torre de Aço Templária', type: 'escudo', rarity: 'Incomum', def: 15, maxHp: 35, price: 240, sellPrice: 100 },
  escudo_espelho: { id: 'escudo_espelho', name: 'Escudo Espelho Divino', type: 'escudo', rarity: 'Raro', def: 26, agi: 8, price: 720, sellPrice: 310 },

  // Amuletos e Anéis
  anel_vitalidade: { id: 'anel_vitalidade', name: 'Anel de Vitalidade', type: 'amuleto', rarity: 'Comum', maxHp: 35, price: 110, sellPrice: 45 },
  anel_forca: { id: 'anel_forca', name: 'Anel do Titã da Montanha', type: 'amuleto', rarity: 'Incomum', atk: 8, maxHp: 25, price: 340, sellPrice: 150 },
  amuleto_sorte: { id: 'amuleto_sorte', name: 'Trevo de Prata Rúnico', type: 'amuleto', rarity: 'Incomum', crit: 8.0, price: 260, sellPrice: 110 },
  pedra_velocidade: { id: 'pedra_velocidade', name: 'Gema da Rapidez Noturna', type: 'amuleto', rarity: 'Raro', agi: 15, price: 620, sellPrice: 270 },
  coracao_fenix: { id: 'coracao_fenix', name: 'Coração da Fénix Imortal', type: 'amuleto', rarity: 'Lendário', maxHp: 110, atk: 18, price: 3200, sellPrice: 1400 },

  // Capacetes, Botas e Anéis Adicionais
  elmo_aco: { id: 'elmo_aco', name: 'Elmo de Aço Reforçado', type: 'capacete', rarity: 'Incomum', def: 12, maxHp: 60, price: 320, sellPrice: 130 },
  tiara_arcana: { id: 'tiara_arcana', name: 'Tiara Arcana Astral', type: 'capacete', rarity: 'Raro', def: 8, maxMp: 70, price: 360, sellPrice: 150 },
  coroa_soberano: { id: 'coroa_soberano', name: 'Coroa do Soberano Supremo', type: 'capacete', rarity: 'Lendário', def: 25, maxHp: 180, maxMp: 120, price: 2800, sellPrice: 1200 },
  botas_couro: { id: 'botas_couro', name: 'Botas de Couro de Batedor', type: 'botas', rarity: 'Comum', agi: 8, def: 4, price: 150, sellPrice: 60 },
  botas_vento: { id: 'botas_vento', name: 'Botas Aladas do Vendaval', type: 'botas', rarity: 'Raro', agi: 18, def: 8, price: 650, sellPrice: 280 },
  botas_sombra: { id: 'botas_sombra', name: 'Botas Noturnas do Espectro', type: 'botas', rarity: 'Lendário', agi: 28, def: 14, price: 2100, sellPrice: 900 },
  anel_rubi: { id: 'anel_rubi', name: 'Anel Carmesim do Dragão', type: 'anel', rarity: 'Raro', atk: 12, crit: 4.0, price: 550, sellPrice: 230 },
  anel_safira: { id: 'anel_safira', name: 'Anel de Cristal Mágico', type: 'anel', rarity: 'Raro', atk: 8, maxMp: 60, price: 480, sellPrice: 200 },

  // Consumíveis e Poções
  erva_revitalizante: { id: 'erva_revitalizante', name: 'Erva Medicinal dos Bosques', type: 'consumivel', rarity: 'Comum', healHp: 25, price: 15, sellPrice: 5 },
  pocao_vida_p: { id: 'pocao_vida_p', name: 'Poção Menor de Vida', type: 'consumivel', rarity: 'Comum', healHp: 50, price: 35, sellPrice: 15 },
  pocao_vida_media: { id: 'pocao_vida_media', name: 'Poção Média de Vida', type: 'consumivel', rarity: 'Incomum', healHp: 100, price: 65, sellPrice: 28 },
  pocao_vida_g: { id: 'pocao_vida_g', name: 'Poção Maior de Vida', type: 'consumivel', rarity: 'Incomum', healHp: 180, price: 95, sellPrice: 40 },
  pocao_mana: { id: 'pocao_mana', name: 'Elixir de Mana Concentrado', type: 'consumivel', rarity: 'Comum', healMp: 70, price: 55, sellPrice: 25 },
  pocao_mana_g: { id: 'pocao_mana_g', name: 'Elixir Arcano Supremo', type: 'consumivel', rarity: 'Incomum', healMp: 160, price: 110, sellPrice: 50 },
  oleo_manutencao: { id: 'oleo_manutencao', name: 'Óleo Mágico de Manutenção', type: 'consumivel', rarity: 'Comum', price: 50, sellPrice: 20 },

  // Materiais
  gosma_slime: { id: 'gosma_slime', name: 'Núcleo Gelatinoso de Slime', type: 'material', rarity: 'Comum', sellPrice: 15 },
  couro_lobo: { id: 'couro_lobo', name: 'Pele de Lobo Feroz', type: 'material', rarity: 'Comum', sellPrice: 28 },
  osso_antigo: { id: 'osso_antigo', name: 'Osso Ancestral Esquelético', type: 'material', rarity: 'Incomum', sellPrice: 45 },
  cristal_mana: { id: 'cristal_mana', name: 'Fragmento de Cristal Arcano', type: 'material', rarity: 'Raro', sellPrice: 70 },
  dente_dragao: { id: 'dente_dragao', name: 'Presa de Dragão Vermelho', type: 'material', rarity: 'Lendário', sellPrice: 350 }
};

// Itens à venda na Loja da Vila (EXPANDIDO - Nenhuma espada lendária é vendida aqui)
const SHOP_ITEMS = [
  'pocao_vida_p', 'pocao_vida_media', 'pocao_vida_g', 'pocao_mana', 'pocao_mana_g', 'erva_revitalizante', 'oleo_manutencao',
  'adaga_enferrujada', 'espada_ferro', 'arco_cacador', 'arco_composto', 'cajado_aprendiz', 'cajado_elemental', 'machado_duplo', 'machado_guerra', 'lanca_trovao', 'espada_aco_valiriano',
  'cajado_necromante', 'manoplas_monge', 'alaude_bardo', 'totem_druida', 'espada_runica_cavaleiro',
  'armadura_couro', 'cota_malha', 'armadura_placas', 'armadura_titanio',
  'manto_sombrio', 'faixa_chi', 'gibao_trovador', 'vestes_druidicas', 'placas_runicas',
  'escudo_madeira', 'elmo_guerreiro', 'escudo_aco', 'escudo_espelho',
  'anel_vitalidade', 'anel_forca', 'amuleto_sorte', 'pedra_velocidade'
];

// 3. Monstros para PvE
const MONSTERS = {
  slime: { id: 'slime', name: 'Slime Gelatinoso Verde', level: 1, hp: 45, maxHp: 45, atk: 9, def: 3, agi: 6, xp: 22, coins: 18, drops: [{ item: 'gosma_slime', chance: 0.8 }, { item: 'erva_revitalizante', chance: 0.4 }] },
  lobo: { id: 'lobo', name: 'Lobo Selvagem dos Bosques', level: 3, hp: 75, maxHp: 75, atk: 18, def: 7, agi: 14, xp: 50, coins: 38, drops: [{ item: 'couro_lobo', chance: 0.75 }, { item: 'pocao_vida_p', chance: 0.3 }] },
  goblin: { id: 'goblin', name: 'Goblin Salteador do Trilho', level: 5, hp: 120, maxHp: 120, atk: 25, def: 12, agi: 16, xp: 90, coins: 70, drops: [{ item: 'adaga_enferrujada', chance: 0.35 }, { item: 'pocao_vida_p', chance: 0.5 }] },
  esqueleto: { id: 'esqueleto', name: 'Guarda Esqueleto Antigo', level: 8, hp: 175, maxHp: 175, atk: 35, def: 20, agi: 11, xp: 155, coins: 120, drops: [{ item: 'osso_antigo', chance: 0.8 }, { item: 'escudo_madeira', chance: 0.3 }] },
  gargula: { id: 'gargula', name: 'Gárgula Alada de Pedra', level: 10, hp: 220, maxHp: 220, atk: 42, def: 25, agi: 13, xp: 200, coins: 160, drops: [{ item: 'cristal_mana', chance: 0.4 }, { item: 'elmo_guerreiro', chance: 0.25 }] },
  orc: { id: 'orc', name: 'Orc Berserker do Pântano', level: 12, hp: 280, maxHp: 280, atk: 52, def: 30, agi: 15, xp: 275, coins: 240, drops: [{ item: 'machado_guerra', chance: 0.25 }, { item: 'pocao_vida_g', chance: 0.6 }] },
  basilisco: { id: 'basilisco', name: 'Basilisco dos Olhos Tóxicos', level: 14, hp: 350, maxHp: 350, atk: 62, def: 38, agi: 18, xp: 360, coins: 310, drops: [{ item: 'pedra_velocidade', chance: 0.2 }, { item: 'pocao_mana_g', chance: 0.5 }] },
  golem: { id: 'golem', name: 'Golem de Granito Encantado', level: 16, hp: 450, maxHp: 450, atk: 70, def: 48, agi: 8, xp: 460, coins: 410, drops: [{ item: 'cristal_mana', chance: 0.7 }, { item: 'armadura_placas', chance: 0.2 }] },
  quimera: { id: 'quimera', name: 'Quimera Tripla do Desfiladeiro', level: 19, hp: 600, maxHp: 600, atk: 88, def: 52, agi: 20, xp: 700, coins: 620, drops: [{ item: 'anel_forca', chance: 0.25 }, { item: 'pocao_vida_g', chance: 0.8 }] },
  dragao: { id: 'dragao', name: 'Dragão Vermelho Vulcânico', level: 22, hp: 800, maxHp: 800, atk: 105, def: 65, agi: 24, xp: 1000, coins: 950, drops: [{ item: 'dente_dragao', chance: 0.9 }, { item: 'espada_sagrada', chance: 0.15 }, { item: 'armadura_dragao', chance: 0.15 }] },
  cavaleiro_morte: { id: 'cavaleiro_morte', name: 'Cavaleiro da Morte Espectral', level: 27, hp: 1100, maxHp: 1100, atk: 140, def: 80, agi: 22, xp: 1500, coins: 1400, drops: [{ item: 'espada_runica', chance: 0.2 }, { item: 'armadura_titanio', chance: 0.2 }] },
  behemoth: { id: 'behemoth', name: 'Behemoth Destruidor das Montanhas', level: 35, hp: 1750, maxHp: 1750, atk: 195, def: 115, agi: 16, xp: 2400, coins: 2200, drops: [{ item: 'coracao_fenix', chance: 0.15 }, { item: 'dente_dragao', chance: 0.7 }] },
  arqui_demonio: { id: 'arqui_demonio', name: 'Arqui-Demónio do Abismo', level: 45, hp: 2600, maxHp: 2600, atk: 250, def: 145, agi: 26, xp: 3600, coins: 3400, drops: [{ item: 'coracao_fenix', chance: 0.35 }, { item: 'armadura_dragao', chance: 0.3 }] },

  // Monstros Supremos / Elite (Desbloqueados após vencer todos os monstros normais)
  leviata: { id: 'leviata', name: '🌊 Leviatã dos Mares Abissais', level: 55, hp: 4500, maxHp: 4500, atk: 340, def: 200, agi: 30, xp: 6200, coins: 5500, supreme: true, drops: [{ item: 'armadura_titanio', chance: 0.4 }, { item: 'coracao_fenix', chance: 0.4 }] },
  fenix_sombria: { id: 'fenix_sombria', name: '🦅 Fénix das Chamas Negras', level: 65, hp: 6200, maxHp: 6200, atk: 420, def: 240, agi: 38, xp: 9500, coins: 8200, supreme: true, drops: [{ item: 'coracao_fenix', chance: 0.7 }, { item: 'dente_dragao', chance: 0.8 }] },
  colosso_runico: { id: 'colosso_runico', name: '🗿 Colosso de Adamantium Ancestral', level: 75, hp: 8800, maxHp: 8800, atk: 520, def: 320, agi: 22, xp: 14500, coins: 12500, supreme: true, drops: [{ item: 'espada_sagrada', chance: 0.3 }, { item: 'armadura_dragao', chance: 0.5 }] },
  imperador_vazio: { id: 'imperador_vazio', name: '🌌 Imperador do Vazio Cósmico', level: 88, hp: 13000, maxHp: 13000, atk: 660, def: 410, agi: 45, xp: 23000, coins: 19000, supreme: true, drops: [{ item: 'espada_sagrada', chance: 0.5 }, { item: 'coracao_fenix', chance: 0.8 }] },
  deus_caos: { id: 'deus_caos', name: '☠️ Avatar do Caos Primordial', level: 100, hp: 19500, maxHp: 19500, atk: 880, def: 530, agi: 52, xp: 38000, coins: 32000, supreme: true, drops: [{ item: 'espada_sagrada', chance: 0.8 }, { item: 'armadura_dragao', chance: 0.8 }] }
};

// 4. Missões da Guilda (Expandidas com patentes de aventureiro)
const QUESTS = {
  mis_1: { id: 'mis_1', name: 'Limpeza dos Pomares', level: 1, rankReq: 'Aprendiz', desc: 'Caçar 3 Slimes que invadiram os pomares da vila.', xp: 35, coins: 45, drop: 'pocao_vida_p', cdMinutes: 10 },
  mis_2: { id: 'mis_2', name: 'Segurança dos Pastores', level: 3, rankReq: 'Aprendiz', desc: 'Afugentar a alcateia de lobos das colinas do sul.', xp: 75, coins: 90, drop: 'couro_lobo', cdMinutes: 20 },
  mis_3: { id: 'mis_3', name: 'Recuperar Carga Roubada', level: 5, rankReq: 'Bronze', desc: 'Emboscar o acampamento goblin e recuperar suprimentos.', xp: 140, coins: 170, drop: 'anel_vitalidade', cdMinutes: 30 },
  mis_4: { id: 'mis_4', name: 'Exploração das Catacumbas', level: 8, rankReq: 'Bronze', desc: 'Purificar a cripta sagrada infestada por mortos-vivos.', xp: 250, coins: 310, drop: 'pocao_vida_g', cdMinutes: 45 },
  mis_5: { id: 'mis_5', name: 'Defesa dos Portões da Vila', level: 12, rankReq: 'Prata', desc: 'Repelir a guarda avançada dos orcs que marcha para as muralhas.', xp: 440, coins: 550, drop: 'cota_malha', cdMinutes: 60 },
  mis_6: { id: 'mis_6', name: 'Incursão ao Covil do Dragão', level: 18, rankReq: 'Ouro', desc: 'Conquistar o cume em chamas e desafiar a fera lendária.', xp: 950, coins: 1350, drop: 'espada_runica', cdMinutes: 90 },
  mis_7: { id: 'mis_7', name: 'Expedição às Ruínas Antigas', level: 22, rankReq: 'Platina', desc: 'Investigar relíquias esquecidas guardadas por gárgulas ancestrais.', xp: 1300, coins: 1800, drop: 'cristal_mana', cdMinutes: 110 },
  mis_8: { id: 'mis_8', name: 'Caçada ao Basilisco Venenoso', level: 28, rankReq: 'Platina', desc: 'Neutralizar o basilisco gigante nos pântanos proibidos.', xp: 1800, coins: 2500, drop: 'pedra_velocidade', cdMinutes: 130 },
  mis_9: { id: 'mis_9', name: 'Exorcismo na Mansão Assombrada', level: 35, rankReq: 'Diamante', desc: 'Libertar a alma dos cavaleiros aprisionados na escuridão.', xp: 2500, coins: 3400, drop: 'pocao_mana_g', cdMinutes: 150 },
  mis_10: { id: 'mis_10', name: 'Abate do Behemoth Colossal', level: 42, rankReq: 'Diamante', desc: 'Derrubar o monstro titânico que esmaga os passos alpinos.', xp: 3300, coins: 4600, drop: 'armadura_titanio', cdMinutes: 180 },
  mis_11: { id: 'mis_11', name: 'Incursão ao Vulcão da Perdição', level: 50, rankReq: 'Mestre', desc: 'Confrontar demónios nas câmaras magmáticas mais profundas.', xp: 4500, coins: 6200, drop: 'dente_dragao', cdMinutes: 210 },
  mis_12: { id: 'mis_12', name: 'Eliminar a Avatar da Calamidade', level: 60, rankReq: 'Lendário', desc: 'Derrotar a entidade cósmica prestes a aniquilar o reino isekai.', xp: 6500, coins: 9500, drop: 'coracao_fenix', cdMinutes: 240 }
};

// 5. Sistema de Rankings de Aventureiros
const ADVENTURER_RANKS = [
  { rank: 'Aprendiz', minLevel: 1, minQuests: 0, rewardCoins: 0, title: 'Iniciante dos Caminhos' },
  { rank: 'Bronze', minLevel: 5, minQuests: 2, rewardCoins: 300, title: 'Batedor de Bronze' },
  { rank: 'Prata', minLevel: 10, minQuests: 5, rewardCoins: 750, title: 'Veterano de Prata' },
  { rank: 'Ouro', minLevel: 18, minQuests: 10, rewardCoins: 1500, title: 'Campeão Dourado' },
  { rank: 'Platina', minLevel: 26, minQuests: 18, rewardCoins: 2800, title: 'Guardião de Platina' },
  { rank: 'Diamante', minLevel: 35, minQuests: 28, rewardCoins: 4500, title: 'Heroico Diamante' },
  { rank: 'Mestre', minLevel: 45, minQuests: 40, rewardCoins: 7000, title: 'Mestre da Guilda' },
  { rank: 'Lendário', minLevel: 60, minQuests: 60, rewardCoins: 12000, title: 'Soberano Lendário' }
];

function getAdventurerRankInfo(rankName = 'Aprendiz') {
  const norm = String(rankName || 'Aprendiz').toLowerCase();
  const idx = ADVENTURER_RANKS.findIndex(r => r.rank.toLowerCase() === norm);
  const currentIdx = idx >= 0 ? idx : 0;
  return {
    index: currentIdx,
    current: ADVENTURER_RANKS[currentIdx],
    next: currentIdx + 1 < ADVENTURER_RANKS.length ? ADVENTURER_RANKS[currentIdx + 1] : null,
    isMax: currentIdx === ADVENTURER_RANKS.length - 1
  };
}

// Patentes além do Lendário: Herói e Vilão (progressão exclusiva por Dungeons e Masmorras)
const HERO_RANKS = [
  { tier: 1, name: 'Herói Iniciante', minFloors: 15, minBosses: 2, rewardCoins: 15000 },
  { tier: 2, name: 'Herói Guardião', minFloors: 40, minBosses: 6, rewardCoins: 25000 },
  { tier: 3, name: 'Herói Nobre da Aliança', minFloors: 80, minBosses: 12, rewardCoins: 40000 },
  { tier: 4, name: 'Herói Sagrado dos Reinos', minFloors: 140, minBosses: 20, rewardCoins: 65000 },
  { tier: 5, name: 'Semideus Heróico da Criação', minFloors: 220, minBosses: 32, rewardCoins: 100000 }
];

const VILLAIN_RANKS = [
  { tier: 1, name: 'Vilão Renegado', minFloors: 15, minBosses: 2, rewardCoins: 15000 },
  { tier: 2, name: 'Vilão Tirano das Trevas', minFloors: 40, minBosses: 6, rewardCoins: 25000 },
  { tier: 3, name: 'Lorde Caótico do Abismo', minFloors: 80, minBosses: 12, rewardCoins: 40000 },
  { tier: 4, name: 'Soberano da Ruína Cósmica', minFloors: 140, minBosses: 20, rewardCoins: 65000 },
  { tier: 5, name: 'Divindade Suprema do Apocalipse', minFloors: 220, minBosses: 32, rewardCoins: 100000 }
];

function getHeroVillainRankInfo(path, rankVal) {
  const isVillain = String(path).toLowerCase() === 'vilao';
  const list = isVillain ? VILLAIN_RANKS : HERO_RANKS;
  if (!rankVal || rankVal === 0 || rankVal === '0') {
    return { index: -1, current: null, next: list[0], isMax: false };
  }
  const idx = typeof rankVal === 'number' || /^\d+$/.test(rankVal)
    ? list.findIndex(r => r.tier === Number(rankVal))
    : list.findIndex(r => r.name.toLowerCase() === String(rankVal).toLowerCase());

  if (idx < 0) {
    return { index: -1, current: null, next: list[0], isMax: false };
  }
  return {
    index: idx,
    current: list[idx],
    next: idx + 1 < list.length ? list[idx + 1] : null,
    isMax: idx === list.length - 1
  };
}

// 6. Gestor de Desafios PvP, Raids de Guilda e Parties Independentes
const pendingDuels = new Map(); // key: `${groupId}:${targetId}` -> { challengerId, targetId, bet, expiresAt }
const questCooldowns = new Map(); // key: `${groupId}:${userId}:${questId}` -> timestamp
const activeRaids = new Map(); // key: groupId -> { dungeonId, floor, leaderId, members: Set([userId]), enemy, expiresAt }
const activeParties = new Map(); // key: groupId -> { leaderId, leaderName, dungeonKey, floor, members: Set([userId]), memberStats: Map, createdAt, expiresAt }

// 6. As 8 Grandes Dungeons (1 a 4 com 100 Andares; 5 a 8 com 200 Andares)
const DUNGEONS = {
  torre_eclipse: {
    id: 'torre_eclipse',
    num: 1,
    name: 'Torre do Eclipse Eterno',
    theme: 'Sombra e Vácuo Cósmico',
    desc: 'Torre colossal que perfura o cosmos sombrio, guardada por aberrações do vácuo e titãs estelares.',
    maxFloors: 100,
    legendaryDrop: 'lamina_vazio',
    bosses: {
      10: { name: 'Lord das Sombras Umbrais', hp: 1200, atk: 75, def: 35, skill: 'Mortalha da Meia-Noite' },
      20: { name: 'Quimera do Eclipse Galáctico', hp: 2000, atk: 110, def: 55, skill: 'Saliva de Antimatéria' },
      30: { name: 'Cavaleiro do Vazio Sem Rosto', hp: 3100, atk: 155, def: 75, skill: 'Corte Dimensional' },
      40: { name: 'Arquimago da Noite Estelar', hp: 4200, atk: 200, def: 95, skill: 'Chuva de Cometas Negros' },
      50: { name: 'Devorador de Supernovas', hp: 5800, atk: 260, def: 130, skill: 'Onda Gravitacional Escura' },
      60: { name: 'Lorde dos Buracos Negros', hp: 7600, atk: 330, def: 170, skill: 'Vórtice Espacial' },
      70: { name: 'Sentinela da Singularidade Obscura', hp: 9600, atk: 400, def: 215, skill: 'Pulso de Antimatéria' },
      80: { name: 'Imperador do Vácuo Estelar', hp: 11800, atk: 480, def: 265, skill: 'Desintegração Atómica' },
      90: { name: 'Avatar da Matéria Escura', hp: 14500, atk: 575, def: 320, skill: 'Colapso Dimensional' },
      100: { name: '🌑 Eclipse Supremo, Fim de Todas as Dimensões', hp: 18500, atk: 680, def: 380, skill: 'Supernova do Fim dos Tempos', isFinal: true }
    }
  },
  abismo_dragao: {
    id: 'abismo_dragao',
    num: 2,
    name: 'Abismo do Dragão do Caos',
    theme: 'Magma e Fogo Primordial',
    desc: 'As profundezas de um vulcão primordial com rios de lava fervente e guardiões draconianos.',
    maxFloors: 100,
    legendaryDrop: 'furia_dragao',
    bosses: {
      10: { name: 'Serpente de Magma Incandescente', hp: 1400, atk: 80, def: 40, skill: 'Onda Térmica Solar' },
      20: { name: 'General Draconiano Ignis', hp: 2300, atk: 120, def: 65, skill: 'Golpe do Trovão de Fogo' },
      30: { name: 'Hydra Vulcânica de Cinco Cabeças', hp: 3500, atk: 170, def: 85, skill: 'Fúria Quíntupla de Chamas' },
      40: { name: 'Titã do Fogo Devastador', hp: 4800, atk: 225, def: 110, skill: 'Terramoto Sísmico de Lava' },
      50: { name: 'Dragão Vermelho do Tártaro', hp: 6900, atk: 290, def: 150, skill: 'Sopro do Apocalipse Dracônico' },
      60: { name: 'Salamandra Solar Ancestral', hp: 8600, atk: 365, def: 190, skill: 'Inferno Incandescente' },
      70: { name: 'Drake Blindado de Obsidiana', hp: 10800, atk: 440, def: 240, skill: 'Escamas de Rocha Viva' },
      80: { name: 'Wyrm Colossal das Profundezas', hp: 13200, atk: 525, def: 295, skill: 'Tsunami de Lava Fundida' },
      90: { name: 'Soberano da Calamidade Vulcânica', hp: 16000, atk: 615, def: 350, skill: 'Erupção Cataclísmica' },
      100: { name: '🌋 Ignis Imperial, o Dragão Deus do Caos Infinito', hp: 21000, atk: 730, def: 415, skill: 'Chamas da Criação e Destruição', isFinal: true }
    }
  },
  necropole_almas: {
    id: 'necropole_almas',
    num: 3,
    name: 'Necrópole das Almas Esquecidas',
    theme: 'Trevas e Morte Espectral',
    desc: 'Catacumbas subterrâneas amaldiçoadas onde reis mortos e ceifadores de almas aguardam presas.',
    maxFloors: 100,
    legendaryDrop: 'ceifadora_almas',
    bosses: {
      10: { name: 'Ceifador Menor da Cripta', hp: 1300, atk: 85, def: 30, skill: 'Toque Cadavérico Gélido' },
      20: { name: 'Banshee da Agonia Eterna', hp: 2100, atk: 125, def: 50, skill: 'Lamento dos Condenados' },
      30: { name: 'Lich Rei Malazar o Imortal', hp: 3300, atk: 180, def: 80, skill: 'Prisão de Almas Perdidas' },
      40: { name: 'Cavaleiro da Morte Decaído', hp: 4500, atk: 235, def: 105, skill: 'Espada do Sangue Amaldiçoado' },
      50: { name: 'Ceifador Titânico das Almas', hp: 6400, atk: 280, def: 140, skill: 'Sentença da Morte Absoluta' },
      60: { name: 'General Espectro da Perdição', hp: 8200, atk: 355, def: 180, skill: 'Névoa Letal' },
      70: { name: 'Rei Necromante dos Túmulos Perdidos', hp: 10400, atk: 430, def: 230, skill: 'Exército das Sombras' },
      80: { name: 'Avatar da Ceifa Sombria', hp: 12600, atk: 510, def: 285, skill: 'Dreno Vital Eterno' },
      90: { name: 'Titã Ósseo de Mil Esqueletos', hp: 15400, atk: 605, def: 340, skill: 'Colosso Macabro' },
      100: { name: '💀 Thanatos Desperto, Soberano Absoluto da Morte', hp: 20000, atk: 710, def: 405, skill: 'Sentença do Vazio Sem Volta', isFinal: true }
    }
  },
  labirinto_valhalla: {
    id: 'labirinto_valhalla',
    num: 4,
    name: 'Labirinto Celestial de Valhalla',
    theme: 'Luz Sagrada e Julgamento Divino',
    desc: 'Fortaleza celestial suspensa entre nuvens e trovões cósmicos, guardada pelo tribunal dos deuses.',
    maxFloors: 100,
    legendaryDrop: 'soberana_luz',
    bosses: {
      10: { name: 'Guardião dos Portões de Platina', hp: 1500, atk: 70, def: 50, skill: 'Escudo Inviolável da Luz' },
      20: { name: 'Valkíria Guerreira Alada', hp: 2400, atk: 130, def: 70, skill: 'Investida dos Céus Sagrados' },
      30: { name: 'Seraphim da Justiça Feroz', hp: 3600, atk: 185, def: 90, skill: 'Chama Purificadora Cósmica' },
      40: { name: 'Querubim do Julgamento Divino', hp: 4900, atk: 240, def: 120, skill: 'Espada da Penitência' },
      50: { name: 'Arcanjo da Penitência Sagrada', hp: 7500, atk: 320, def: 165, skill: 'Julgamento Celestial' },
      60: { name: 'Comandante da Guarda Dourada', hp: 9200, atk: 390, def: 210, skill: 'Lança Solar' },
      70: { name: 'Juiz Celeste dos Nove Reinos', hp: 11500, atk: 470, def: 260, skill: 'Trovão Divino' },
      80: { name: 'Querubim da Ira Solar', hp: 14000, atk: 550, def: 320, skill: 'Radiação Divina' },
      90: { name: 'Serafim Supremo do Apocalipse Solar', hp: 17200, atk: 650, def: 380, skill: 'Asas da Aniquilação' },
      100: { name: '⚡ Odin Todo-Poderoso, Soberano Celestial de Valhalla', hp: 23000, atk: 770, def: 450, skill: 'Lança de Gungnir & Trovão Supremo', isFinal: true }
    }
  },
  templo_apocalipse: {
    id: 'templo_apocalipse',
    num: 5,
    name: 'Templo do Apocalipse Cósmico',
    theme: 'Cataclismo e Entropia Universal',
    desc: 'Ruínas cósmicas antigas onde as forças que moldaram o universo agora aguardam para destruí-lo. 200 andares impiedosos.',
    maxFloors: 200,
    legendaryDrop: 'foice_juizo_final',
    finalBoss: { name: '🔱 Arauto Cósmico do Juízo Final Universal', hp: 55000, atk: 1400, def: 750, skill: 'Juízo Cósmico Irreversível', isFinal: true }
  },
  abismo_vazio: {
    id: 'abismo_vazio',
    num: 6,
    name: 'Abismo do Vazio Eterno',
    theme: 'Antimatéria e Vácuo Infinito',
    desc: 'Fenda colossal no tecido da realidade onde nenhuma luz jamais escapou. 200 andares de escuridão pura.',
    maxFloors: 200,
    legendaryDrop: 'lamina_eclipse_infinito',
    finalBoss: { name: '⚔️ Soberano da Escuridão e Eclipse Infinito', hp: 58000, atk: 1500, def: 800, skill: 'Devorador da Realidade', isFinal: true }
  },
  fortaleza_titas: {
    id: 'fortaleza_titas',
    num: 7,
    name: 'Fortaleza dos Titãs Primordiais',
    theme: 'Tempo, Rocha e Matéria Primordial',
    desc: 'Cidadela forjada nos primórdios do tempo pelos titãs que ergueram os continentes. 200 andares monumentais.',
    maxFloors: 200,
    legendaryDrop: 'machado_tempo',
    finalBoss: { name: '🪓 Cronos Titã, Destruidor do Fluxo Temporal', hp: 64000, atk: 1600, def: 880, skill: 'Fratura Temporal Eterna', isFinal: true }
  },
  purgatorio_trevas: {
    id: 'purgatorio_trevas',
    num: 8,
    name: 'Purgatório das Trevas Profundas',
    theme: 'Fogo Noturno e Danação Eterna',
    desc: 'O reino mais infernal e temido de toda a existência, onde almas condenadas ardem em fogo noturno. 200 andares brutais.',
    maxFloors: 200,
    legendaryDrop: 'montante_fogo_noturno',
    finalBoss: { name: '🔥 Imperador Caído do Fogo Noturno Eterno', hp: 70000, atk: 1750, def: 950, skill: 'Chama Negra do Apocalipse', isFinal: true }
  }
};

function getDungeonFloorInfo(dungeonKey, floor) {
  const d = DUNGEONS[dungeonKey];
  if (!d) return null;
  const clampedFloor = Math.max(1, Math.min(d.maxFloors, Number(floor) || 1));
  const isBossFloor = clampedFloor % 10 === 0;

  if (isBossFloor) {
    if (clampedFloor === d.maxFloors && d.finalBoss) {
      return {
        dungeon: d,
        floor: clampedFloor,
        isBoss: true,
        enemy: d.finalBoss,
        isFinal: true
      };
    }
    if (d.bosses && d.bosses[clampedFloor]) {
      return {
        dungeon: d,
        floor: clampedFloor,
        isBoss: true,
        enemy: d.bosses[clampedFloor],
        isFinal: clampedFloor === d.maxFloors
      };
    }

    // Boss gerado proceduralmente para dungeons de 200 andares (andares 10..190)
    const bossNamesMap = {
      templo_apocalipse: ['Guardião Astral da Ruína', 'Sentinela dos Planetas Mortos', 'Titã Estelar Caído', 'Arauto da Gravidade Obscura', 'Vanguardista do Horizonte de Eventos'],
      abismo_vazio: ['Eco do Vazio Insondável', 'Devorador da Luz Eterna', 'Lorde da Fenda Dimensional', 'Ceifador da Antimatéria', 'Arconte da Singularidade'],
      fortaleza_titas: ['Golias da Rocha Primária', 'Guardião das Areias do Tempo', 'Colosso da Gravidade Ancestral', 'Monólito da Destruição', 'Rei Titã da Fúria Terrestre'],
      purgatorio_trevas: ['Demónio das Brasas Negras', 'Executor do Purgatório Carmesim', 'Juiz das Almas em Prantos', 'Senhor da Calamidade Noturna', 'Besta Infernal das Chamas Eternas']
    };
    const list = bossNamesMap[dungeonKey] || ['Lorde Guardião do Andar'];
    const idx = (Math.floor(clampedFloor / 10) - 1) % list.length;
    const isHardBoss = clampedFloor >= 50;
    const hardMultiplier = isHardBoss ? 1.45 : 1.0;
    const bName = `${list[idx]} (Andar ${clampedFloor})${isHardBoss ? ' 🔥 [BOSS DIFÍCIL]' : ''}`;
    const bHp = Math.floor((2200 + clampedFloor * 240) * hardMultiplier);
    const bAtk = Math.floor((110 + clampedFloor * 6.5) * (isHardBoss ? 1.3 : 1.0));
    const bDef = Math.floor((55 + clampedFloor * 3.6) * (isHardBoss ? 1.25 : 1.0));

    return {
      dungeon: d,
      floor: clampedFloor,
      isBoss: true,
      enemy: {
        name: bName,
        hp: bHp,
        atk: bAtk,
        def: bDef,
        skill: 'Fúria Destruidora do Andar'
      },
      isFinal: false
    };
  }

  // Andares normais com criaturas progressivas e temáticas
  const scaling = clampedFloor / d.maxFloors;
  const is200 = d.maxFloors >= 200;
  const mobHp = Math.floor(180 + scaling * (is200 ? 5000 : 2600));
  const mobAtk = Math.floor(30 + scaling * (is200 ? 300 : 160));
  const mobDef = Math.floor(15 + scaling * (is200 ? 160 : 85));

  const themeMobs = {
    torre_eclipse: ['Espectro da Penumbra', 'Aparição do Vazio', 'Guerreiro de Antimatéria', 'Devorador Estelar', 'Sentinela do Cosmos'],
    abismo_dragao: ['Salamandra Ígnea', 'Cão Magmático do Tártaro', 'Elemental de Fogo Primordial', 'Guardião de Cinzas Vulcânicas', 'Drake Menor de Lava'],
    necropole_almas: ['Necrófago Sombrio', 'Aparição Chorosa', 'Múmia Carmesim', 'Lorde Cadavérico da Cripta', 'Esqueleto Gigante Corrompido'],
    labirinto_valhalla: ['Sentinela Querubim', 'Valquíria Menor de Bronze', 'Arconte da Luz Sagrada', 'Paladino Celeste de Ouro', 'Leão Dourado de Asgard'],
    templo_apocalipse: ['Sombra do Fim dos Tempos', 'Parasita da Entropia', 'Guardião do Vórtice Astral', 'Espectro da Gravidade Invertida', 'Devorador de Estrelas'],
    abismo_vazio: ['Vulto da Não-Existência', 'Fragmento de Vácuo', 'Guerreiro da Antimatéria Pura', 'Horror das Profundezas Obscuras', 'Muralha de Trevas'],
    fortaleza_titas: ['Gárgula de Basalto Vivo', 'Construto Mecânico Rúnico', 'Sentinela de Ferro Ancestral', 'Golias de Mármore Negro', 'Colosso da Areia Férrea'],
    purgatorio_trevas: ['Espírito Incandescente em Pranto', 'Cão do Inferno Sombrio', 'Carniçal do Purgatório', 'Cavaleiro das Chamas Negras', 'Besta de Enxofre']
  };

  const pool = themeMobs[dungeonKey] || ['Guardião do Andar', 'Monstro da Masmorra', 'Guarda de Elite'];
  const mobName = pool[(clampedFloor - 1) % pool.length];

  return {
    dungeon: d,
    floor: clampedFloor,
    isBoss: false,
    enemy: {
      name: `${mobName} (Andar ${clampedFloor})`,
      hp: mobHp,
      atk: mobAtk,
      def: mobDef,
      skill: 'Investida Territorial'
    },
    isFinal: false
  };
}

// 7. Masmorra Infinita
function getInfiniteFloorInfo(floor) {
  const f = Math.max(1, Number(floor) || 1);
  const isBoss = f % 10 === 0;

  let mobHp, mobAtk, mobDef, xp, coins, name;

  if (f < 100) {
    // Andares 1 a 99: Dificuldade moderada a alta, xp e moedas contidas
    mobHp = Math.floor(180 + f * 48 + Math.pow(f, 1.4) * 3.2);
    mobAtk = Math.floor(28 + f * 3.4 + Math.pow(f, 1.1) * 0.85);
    mobDef = Math.floor(14 + f * 1.9 + Math.pow(f, 1.05) * 0.55);
    xp = Math.max(8, Math.floor(f * 1.5));
    coins = Math.max(6, Math.floor(f * 1.2));
  } else {
    // Andar 100+: Dificuldade brutal e exponencial, recompensas massivas
    const over = f - 99;
    mobHp = Math.floor(8200 + over * 400 + Math.pow(over, 1.5) * 22);
    mobAtk = Math.floor(460 + over * 16 + Math.pow(over, 1.2) * 3.2);
    mobDef = Math.floor(225 + over * 8.5 + Math.pow(over, 1.1) * 2.2);
    xp = Math.floor(f * 25 + Math.pow(over, 1.5) * 16);
    coins = Math.floor(f * 35 + Math.pow(over, 1.5) * 19);
  }

  if (isBoss) {
    mobHp = Math.floor(mobHp * 1.7);
    mobAtk = Math.floor(mobAtk * 1.35);
    mobDef = Math.floor(mobDef * 1.25);
    xp = Math.floor(xp * 2.2);
    coins = Math.floor(coins * 2.5);
    name = `👑 Lorde do Infinito - Guardião da Fenda (Andar ${f})`;
  } else {
    name = `🌀 Aberração Infinita (Andar ${f})`;
  }

  return {
    floor: f,
    isBoss,
    xp,
    coins,
    enemy: {
      name,
      hp: mobHp,
      atk: mobAtk,
      def: mobDef,
      skill: isBoss ? 'Colapso Infinito da Realidade' : 'Pulso Gravitacional'
    }
  };
}

// 8. Função de Retirada / Fuga
function canFleeFromDungeon(dungeonKey, floor) {
  const f = Number(floor) || 1;
  // Chefes nunca permitem fuga
  if (f % 10 === 0) {
    return { canFlee: false, reason: '🚫 Não podes fugir de um combate contra o Chefe do Andar!' };
  }

  if (dungeonKey === 'infinita') {
    if (f >= 100) {
      return { canFlee: false, reason: '🚫 A distorção dimensional a partir do Andar 100 da Masmorra Infinita impede qualquer fuga!' };
    }
    return { canFlee: true };
  }

  const d = DUNGEONS[dungeonKey];
  if (d) {
    if (d.maxFloors === 100 && f >= 70) {
      return { canFlee: false, reason: '🚫 O selo ancestral do Andar 70+ desta Dungeon impede a retirada!' };
    }
    if (d.maxFloors === 200 && f >= 150) {
      return { canFlee: false, reason: '🚫 A gravidade extrema do Andar 150+ desta Grande Dungeon impede a retirada!' };
    }
  }

  return { canFlee: true };
}

function calculateRaidWinChance(guildMembersStats, enemy) {
  if (!Array.isArray(guildMembersStats) || !guildMembersStats.length) return 0;
  let totalAtk = 0;
  let totalDef = 0;
  let totalHp = 0;

  for (const s of guildMembersStats) {
    totalAtk += s.atk;
    totalDef += s.def;
    totalHp += s.maxHp;
  }

  const guildPower = (totalAtk * 1.5) + (totalDef * 1.2) + (totalHp * 0.4);
  const enemyPower = (enemy.atk * 1.6) + (enemy.def * 1.3) + (enemy.hp * 0.35);

  const ratio = guildPower / (guildPower + enemyPower);
  return Math.max(5, Math.min(95, Math.round(ratio * 100)));
}

// 7. Funções de Cálculo e Batalha
function calculateTotalStats(char) {
  if (!char) return null;
  const base = {
    hp: char.hp,
    maxHp: char.max_hp,
    mp: char.mp,
    maxMp: char.max_mp,
    atk: char.atk,
    def: char.def,
    agi: char.agi,
    crit: Number(char.crit) || 5.0
  };

  // Garantia mínima de HP por nível (+500 HP mínimo por nível acima do 1)
  const levelNum = Math.max(1, Number(char.level) || 1);
  if (levelNum > 1) {
    const minHpByLevel = 100 + (levelNum - 1) * 500;
    if (base.maxHp < minHpByLevel) {
      base.maxHp = minHpByLevel;
    }
  }

  // Aprimoramento de Equipamentos (Nível 1 ao 100)
  const weaponLvl = Math.max(1, Math.min(100, Number(char.weapon_level || 1)));
  if (weaponLvl > 1) base.atk += (weaponLvl - 1) * 3;

  const armorLvl = Math.max(1, Math.min(100, Number(char.armor_level || 1)));
  if (armorLvl > 1) {
    base.def += (armorLvl - 1) * 3;
    base.maxHp += (armorLvl - 1) * 35;
  }

  const shieldLvl = Math.max(1, Math.min(100, Number(char.shield_level || 1)));
  if (shieldLvl > 1) {
    base.def += (shieldLvl - 1) * 3;
    base.maxHp += (shieldLvl - 1) * 25;
  }

  const helmetLvl = Math.max(1, Math.min(100, Number(char.helmet_level || 1)));
  if (helmetLvl > 1) {
    base.def += (helmetLvl - 1) * 2;
    base.maxHp += (helmetLvl - 1) * 20;
    base.maxMp += (helmetLvl - 1) * 10;
  }

  const bootsLvl = Math.max(1, Math.min(100, Number(char.boots_level || 1)));
  if (bootsLvl > 1) {
    base.agi += (bootsLvl - 1) * 2;
    base.def += (bootsLvl - 1) * 1;
  }

  const ringLvl = Math.max(1, Math.min(100, Number(char.ring_level || 1)));
  if (ringLvl > 1) {
    base.atk += (ringLvl - 1) * 2;
    base.crit += (ringLvl - 1) * 0.3;
  }

  const amuletLvl = Math.max(1, Math.min(100, Number(char.amulet_level || 1)));
  if (amuletLvl > 1) {
    base.maxHp += (amuletLvl - 1) * 30;
    base.maxMp += (amuletLvl - 1) * 15;
    base.crit += (amuletLvl - 1) * 0.2;
  }

  // Bónus dos Itens Equipados
  const slots = ['weapon', 'armor', 'shield', 'amulet', 'helmet', 'boots', 'ring'];
  for (const s of slots) {
    const itemId = char[s];
    if (itemId && ITEMS[itemId]) {
      const it = ITEMS[itemId];
      if (it.atk) base.atk += it.atk;
      if (it.def) base.def += it.def;
      if (it.agi) base.agi += it.agi;
      if (it.crit) base.crit += it.crit;
      if (it.maxHp) base.maxHp += it.maxHp;
      if (it.maxMp) base.maxMp += it.maxMp;
    }
  }

  // Bónus da Patente Herói / Vilão
  if (char.destiny_path) {
    const p = String(char.destiny_path).toLowerCase();
    const hvInfo = getHeroVillainRankInfo(p, char.hero_villain_rank);
    const tier = hvInfo.current ? hvInfo.current.tier : 1;
    if (p === 'heroi') {
      const hpBonus = 1.25 + (tier - 1) * 0.05;
      const defBonus = 1.15 + (tier - 1) * 0.03;
      base.maxHp = Math.floor(base.maxHp * hpBonus);
      base.def = Math.floor(base.def * defBonus);
    } else if (p === 'vilao') {
      const atkBonus = 1.25 + (tier - 1) * 0.05;
      const critBonus = 15.0 + (tier - 1) * 3.0;
      base.atk = Math.floor(base.atk * atkBonus);
      base.crit += critBonus;
    }
  }

  // Garantir que hp não ultrapassa maxHp
  base.hp = Math.min(base.hp, base.maxHp);
  base.mp = Math.min(base.mp, base.maxMp);

  return base;
}

function simulateTurn(attackerName, defenderName, atkStats, defStats) {
  // Verificação de esquiva baseada na agilidade do defensor vs atacante
  const agiDiff = defStats.agi - atkStats.agi;
  const dodgeChance = Math.max(5, Math.min(30, 8 + Math.floor(agiDiff * 0.8)));
  const dodged = Math.random() * 100 < dodgeChance;

  if (dodged) {
    return {
      dodged: true,
      crit: false,
      damage: 0,
      log: `💨 *${defenderName}* esquivou-se com agilidade do ataque de *${attackerName}*!`
    };
  }

  // Verificação de crítico
  const critRoll = Math.random() * 100 < atkStats.crit;
  const critMultiplier = critRoll ? 1.75 : 1.0;

  // Cálculo de dano: (ATK * fator aleatório) - (DEF * 0.45)
  const variance = 0.88 + Math.random() * 0.24;
  const rawDamage = (atkStats.atk * variance) - (defStats.def * 0.45);
  const damage = Math.max(4, Math.floor(rawDamage * critMultiplier));

  const critTag = critRoll ? ' 💥 *GOLPE CRÍTICO!*' : '';
  return {
    dodged: false,
    crit: critRoll,
    damage,
    log: `⚔️ *${attackerName}* atacou *${defenderName}* causando *${damage} de dano*!${critTag}`
  };
}

function simulatePvECombat(pStats, mob) {
  if (!mob) {
    mob = { name: 'Inimigo', hp: 100, atk: 15, def: 5, xp: 10, coins: 5 };
  }
  let playerHp = pStats.hp;
  let mobHp = mob.hp || 100;
  const logs = [];

  const mStats = {
    atk: mob.atk || 15,
    def: mob.def || 5,
    agi: mob.agi || 10,
    crit: 4.0
  };

  const playerGoesFirst = pStats.agi >= mob.agi;
  let round = 1;

  while (playerHp > 0 && mobHp > 0 && round <= 15) {
    if (playerGoesFirst) {
      const turn1 = simulateTurn('Herói', mob.name, pStats, mStats);
      mobHp -= turn1.damage;
      logs.push(`[Ronda ${round}] ${turn1.log} (${mob.name}: ${Math.max(0, mobHp)}/${mob.hp} HP)`);
      if (mobHp <= 0) break;

      const turn2 = simulateTurn(mob.name, 'Herói', mStats, pStats);
      playerHp -= turn2.damage;
      logs.push(`[Ronda ${round}] ${turn2.log} (Herói: ${Math.max(0, playerHp)}/${pStats.maxHp} HP)`);
      if (playerHp <= 0) break;
    } else {
      const turn1 = simulateTurn(mob.name, 'Herói', mStats, pStats);
      playerHp -= turn1.damage;
      logs.push(`[Ronda ${round}] ${turn1.log} (Herói: ${Math.max(0, playerHp)}/${pStats.maxHp} HP)`);
      if (playerHp <= 0) break;

      const turn2 = simulateTurn('Herói', mob.name, pStats, mStats);
      mobHp -= turn2.damage;
      logs.push(`[Ronda ${round}] ${turn2.log} (${mob.name}: ${Math.max(0, mobHp)}/${mob.hp} HP)`);
      if (mobHp <= 0) break;
    }
    round++;
  }

  const victory = mobHp <= 0 && playerHp > 0;
  const dropsWon = [];
  if (victory && Array.isArray(mob.drops)) {
    for (const d of mob.drops) {
      if (Math.random() <= d.chance) {
        dropsWon.push(d.item);
      }
    }
  }

  // Consumo de Mana durante o combate proporcional às habilidades e poder de classe
  const baseMpCost = Math.max(14, Math.floor(14 + (pStats.maxMp * 0.08) + round * 5.5));
  const mpCost = Math.min(pStats.mp, baseMpCost);
  const playerMpRemaining = Math.max(0, pStats.mp - mpCost);

  return {
    victory,
    rounds: round,
    logs: logs.slice(0, 8), // Primeiras e principais ricas em detalhes
    playerHpRemaining: Math.max(0, playerHp),
    playerMpRemaining,
    mpCost,
    xpGained: victory ? (Number(mob.xp) || 0) : Math.floor((Number(mob.xp) || 0) * 0.15),
    coinsGained: victory ? (Number(mob.coins) || 0) : 0,
    dropsWon
  };
}

function simulatePvPCombat(p1Name, p2Name, p1Stats, p2Stats) {
  let hp1 = p1Stats.hp;
  let hp2 = p2Stats.hp;
  const logs = [];

  const p1First = p1Stats.agi >= p2Stats.agi;
  let round = 1;

  while (hp1 > 0 && hp2 > 0 && round <= 20) {
    if (p1First) {
      const t1 = simulateTurn(p1Name, p2Name, p1Stats, p2Stats);
      hp2 -= t1.damage;
      logs.push(`[Ronda ${round}] ${t1.log} (${p2Name}: ${Math.max(0, hp2)}/${p2Stats.maxHp} HP)`);
      if (hp2 <= 0) break;

      const t2 = simulateTurn(p2Name, p1Name, p2Stats, p1Stats);
      hp1 -= t2.damage;
      logs.push(`[Ronda ${round}] ${t2.log} (${p1Name}: ${Math.max(0, hp1)}/${p1Stats.maxHp} HP)`);
      if (hp1 <= 0) break;
    } else {
      const t1 = simulateTurn(p2Name, p1Name, p2Stats, p1Stats);
      hp1 -= t1.damage;
      logs.push(`[Ronda ${round}] ${t1.log} (${p1Name}: ${Math.max(0, hp1)}/${p1Stats.maxHp} HP)`);
      if (hp1 <= 0) break;

      const t2 = simulateTurn(p1Name, p2Name, p1Stats, p2Stats);
      hp2 -= t2.damage;
      logs.push(`[Ronda ${round}] ${t2.log} (${p2Name}: ${Math.max(0, hp2)}/${p2Stats.maxHp} HP)`);
      if (hp2 <= 0) break;
    }
    round++;
  }

  const winner = hp1 > 0 && hp2 <= 0 ? 1 : (hp2 > 0 && hp1 <= 0 ? 2 : 0);
  return {
    winner, // 1 = p1, 2 = p2, 0 = empate
    rounds: round,
    logs: logs.slice(0, 10),
    hp1Remaining: Math.max(0, hp1),
    hp2Remaining: Math.max(0, hp2)
  };
}


// 9. Motor de Combate PvP Interativo com Dados D10
function rollD10() {
  return Math.floor(Math.random() * 10) + 1;
}

function getD10AttackEffect(roll, pName, targetName, atkValue) {
  if (roll === 1) {
    return {
      type: 'falha_critica',
      name: '💀 Falha Crítica',
      multiplier: 0.2,
      log: `🎲 [D10: 1] 💀 *FALHA CRÍTICA!* *${pName}* tropeçou ao tentar o golpe e quase largou a arma!`
    };
  }
  if (roll <= 3) {
    return {
      type: 'golpe_fraco',
      name: '⚠️ Golpe Fraco',
      multiplier: 0.55,
      log: `🎲 [D10: ${roll}] ⚠️ *GOLPE FRACO!* *${pName}* desferiu um ataque hesitante contra *${targetName}*.`
    };
  }
  if (roll <= 7) {
    return {
      type: 'golpe_normal',
      name: '⚔️ Golpe Padrão',
      multiplier: 1.0,
      log: `🎲 [D10: ${roll}] ⚔️ *${pName}* avançou com técnica marcial equilibrada.`
    };
  }
  if (roll <= 9) {
    return {
      type: 'golpe_forte',
      name: '⚡ Golpe Forte',
      multiplier: 1.35,
      log: `🎲 [D10: ${roll}] ⚡ *GOLPE FORTE!* *${pName}* canalizou poder arcano numa investida vigorosa!`
    };
  }
  return {
    type: 'critico_devastador',
    name: '💥 CRÍTICO DEVASTADOR',
    multiplier: 2.1,
    log: `🎲 [D10: 10] 💥💥 *GOLPE CRÍTICO DEVASTADOR!* *${pName}* desferiu o seu golpe supremo com fúria épica!`
  };
}

function getD10DefenseEffect(roll, defName, attackerName, defValue) {
  if (roll === 1) {
    return {
      type: 'defesa_nula',
      name: '❌ Defesa Aberta',
      damageFactor: 1.4,
      log: `🛡️ [D10: 1] ❌ *DEFESA NULA!* *${defName}* ficou desequilibrado e recebeu impacto ampliado!`
    };
  }
  if (roll <= 3) {
    return {
      type: 'defesa_fraca',
      name: '⚠️ Bloqueio Parcial',
      damageFactor: 1.15,
      log: `🛡️ [D10: ${roll}] ⚠️ *BLOQUEIO PARCIAL.* A guarda de *${defName}* vacilou.`
    };
  }
  if (roll <= 7) {
    return {
      type: 'defesa_normal',
      name: '🛡️ Bloqueio Firme',
      damageFactor: 0.85,
      log: `🛡️ [D10: ${roll}] 🛡️ *${defName}* posicionou o escudo com firmeza.`
    };
  }
  if (roll <= 9) {
    return {
      type: 'esquiva_agil',
      name: '💨 Esquiva Ágil',
      damageFactor: 0.5,
      log: `🛡️ [D10: ${roll}] 💨 *ESQUIVA ÁGIL!* *${defName}* desviou-se de grande parte do impacto!`
    };
  }
  return {
    type: 'bloqueio_perfeito',
    name: '🌟 Bloqueio Perfeito',
    damageFactor: 0.15,
    log: `🛡️ [D10: 10] 🌟 *BLOQUEIO PERFEITO!* *${defName}* defendeu o golpe com maestria lendária!`
  };
}

function simulateD10PvPCombat(p1Name, p2Name, p1Stats, p2Stats) {
  let hp1 = p1Stats.hp;
  let hp2 = p2Stats.hp;
  let mp1 = p1Stats.mp;
  let mp2 = p2Stats.mp;
  const logs = [];

  const p1First = p1Stats.agi >= p2Stats.agi;
  let round = 1;

  while (hp1 > 0 && hp2 > 0 && round <= 15) {
    logs.push(`
━━━ 🥊 *RONDA ${round}* ━━━`);

    const order = p1First
      ? [{ atkName: p1Name, defName: p2Name, atkStats: p1Stats, defStats: p2Stats, isP1: true },
         { atkName: p2Name, defName: p1Name, atkStats: p2Stats, defStats: p1Stats, isP1: false }]
      : [{ atkName: p2Name, defName: p1Name, atkStats: p2Stats, defStats: p1Stats, isP1: false },
         { atkName: p1Name, defName: p2Name, atkStats: p1Stats, defStats: p2Stats, isP1: true }];

    for (const turn of order) {
      if (hp1 <= 0 || hp2 <= 0) break;

      const atkRoll = rollD10();
      const defRoll = rollD10();

      const atkEff = getD10AttackEffect(atkRoll, turn.atkName, turn.defName, turn.atkStats.atk);
      const defEff = getD10DefenseEffect(defRoll, turn.defName, turn.atkName, turn.defStats.def);

      const baseRaw = Math.max(10, (turn.atkStats.atk * atkEff.multiplier) - (turn.defStats.def * 0.45));
      const damage = Math.max(5, Math.floor(baseRaw * defEff.damageFactor));

      if (turn.isP1) {
        hp2 -= damage;
        mp1 = Math.max(0, mp1 - Math.floor(10 + round * 2));
        logs.push(`${atkEff.log}`);
        logs.push(`${defEff.log}`);
        logs.push(`🩸 *${turn.atkName}* causou *${damage} de dano* em *${turn.defName}*! (${turn.defName}: ${Math.max(0, hp2)}/${turn.defStats.maxHp} HP)`);
      } else {
        hp1 -= damage;
        mp2 = Math.max(0, mp2 - Math.floor(10 + round * 2));
        logs.push(`${atkEff.log}`);
        logs.push(`${defEff.log}`);
        logs.push(`🩸 *${turn.atkName}* causou *${damage} de dano* em *${turn.defName}*! (${turn.defName}: ${Math.max(0, hp1)}/${turn.defStats.maxHp} HP)`);
      }
    }

    round++;
  }

  let winner = 0;
  if (hp1 > 0 && hp2 <= 0) winner = 1;
  else if (hp2 > 0 && hp1 <= 0) winner = 2;
  else if (hp1 > hp2) winner = 1;
  else if (hp2 > hp1) winner = 2;

  return {
    winner,
    hp1Remaining: Math.max(0, hp1),
    hp2Remaining: Math.max(0, hp2),
    mp1Remaining: mp1,
    mp2Remaining: mp2,
    rounds: round - 1,
    logs: logs.slice(0, 18)
  };
}

module.exports = {
  CLASSES,
  ITEMS,
  SHOP_ITEMS,
  MONSTERS,
  QUESTS,
  DUNGEONS,
  ADVENTURER_RANKS,
  getAdventurerRankInfo,
  HERO_RANKS,
  VILLAIN_RANKS,
  getHeroVillainRankInfo,
  activeRaids,
  activeParties,
  getDungeonFloorInfo,
  getInfiniteFloorInfo,
  canFleeFromDungeon,
  calculateRaidWinChance,
  pendingDuels,
  questCooldowns,
  calculateTotalStats,
  simulatePvECombat,
  simulatePvPCombat,
  simulateD10PvPCombat
};
