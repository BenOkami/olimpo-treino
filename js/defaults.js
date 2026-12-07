// Programação e listas padrão. Tudo aqui é editável pelo usuário depois.
import { todayISO, uid } from './util.js';

// extra: 's' (série em segundos) ou { unit, rest (segundos de descanso), note (técnica) }
const ex = (name, sets, repMin, repMax, extra = {}) => ({ id: uid(), name, sets, repMin, repMax, ...(typeof extra === 'string' ? { unit: extra } : extra) });

// Descansos da ficha: exercícios principais 2–3 min, isoladores 60–90 s
const MAIN = 150, ISO = 75;
const DROP = 'Última série: drop-set (reduza a carga uma vez e continue).';
const TECH = 'Priorize progressão de carga e execução controlada.';

// Abdômen da ficha, feito todos os dias de treino: no fim dos treinos A, B e C e como treino D na quinta e na sexta
export const ABS_NAMES = ['Abdominal na polia', 'Elevação de pernas', 'Prancha'];
const abs = () => [
  ex('Abdominal na polia', 3, 15, 15, { rest: 60 }),
  ex('Elevação de pernas', 3, 12, 12, { rest: 60 }),
  ex('Prancha', 3, 30, 45, { unit: 's', rest: 60 }),
];

// Semana da ficha: A, B, C, corrida + abdômen, cardio leve + abdômen e dois dias de descanso.
// Cada dia tem uma atividade principal (type/ref), uma corrida opcional no mesmo dia (run)
// e outras atividades do mesmo dia (with), como o abdômen junto da corrida e do cardio.
export const ABS_DAY = { type: 'strength', ref: 'D' };
export const defaultDays = () => [
  { type: 'strength', ref: 'A' },
  { type: 'strength', ref: 'B' },
  { type: 'strength', ref: 'C' },
  { type: 'run', ref: 'A', with: [{ ...ABS_DAY }] },
  { type: 'cardio', with: [{ ...ABS_DAY }] },
  { type: 'rest' },
  { type: 'rest' },
];

export const defaultStrength = () => ({
  A: {
    name: 'Treino A', groups: 'Peitoral • Ombros • Tríceps • Abdômen',
    exercises: [
      ex('Supino inclinado com halteres', 4, 6, 10, { rest: MAIN, note: TECH }),
      ex('Supino reto com barra', 3, 8, 10, { rest: MAIN, note: TECH }),
      ex('Crossover na polia', 3, 12, 15, { rest: ISO, note: DROP }),
      ex('Desenvolvimento com halteres', 3, 8, 10, { rest: MAIN }),
      ex('Elevação lateral na polia', 4, 12, 15, { rest: ISO, note: DROP }),
      ex('Tríceps testa', 3, 8, 12, { rest: ISO }),
      ex('Tríceps na polia (corda)', 3, 12, 15, { rest: ISO }),
      ...abs(),
    ],
  },
  B: {
    name: 'Treino B', groups: 'Costas • Bíceps • Antebraços • Abdômen',
    exercises: [
      ex('Puxada frontal', 4, 6, 10, { rest: MAIN, note: 'Pode trocar pela barra fixa.' }),
      ex('Remada curvada com barra', 3, 8, 10, { rest: MAIN }),
      ex('Remada articulada unilateral', 3, 10, 12, { rest: 90 }),
      ex('Pullover na polia', 3, 12, 15, { rest: ISO, note: DROP }),
      ex('Rosca direta', 3, 8, 10, { rest: 90 }),
      ex('Rosca inclinada com halteres', 3, 10, 12, { rest: ISO }),
      ex('Rosca martelo', 3, 10, 12, { rest: ISO, note: 'Última série: rest-pause (pausa curta e mais algumas repetições, mantendo a execução).' }),
      ...abs(),
    ],
  },
  C: {
    name: 'Treino C', groups: 'Pernas completas • Abdômen',
    exercises: [
      ex('Agachamento livre', 4, 6, 10, { rest: 180, note: 'Não sacrifique a técnica para aumentar a carga.' }),
      ex('Leg press 45°', 3, 10, 12, { rest: MAIN }),
      ex('Cadeira extensora', 3, 12, 15, { rest: ISO, note: DROP }),
      ex('Mesa flexora', 4, 10, 12, { rest: ISO }),
      ex('Stiff', 3, 8, 12, { rest: MAIN, note: 'Não sacrifique a técnica para aumentar a carga.' }),
      ex('Panturrilha em pé', 4, 12, 15, { rest: 60 }),
      ex('Panturrilha sentado', 3, 15, 20, { rest: 60, note: 'Pausa de 2 s na contração e alongamento controlado.' }),
      ...abs(),
    ],
  },
  D: {
    name: 'Abdômen', groups: 'Abdominal na polia • Elevação de pernas • Prancha',
    exercises: abs(),
  },
});

export const RUN_NAMES = {
  A: { name: 'Corrida A – Resistência', short: 'Resistência', goals: '25–35 min em ritmo moderado' },
  B: { name: 'Corrida B – Velocidade', short: 'Velocidade', goals: 'Velocidade, ritmo e tiros' },
};
export const REST_NAME = { name: 'Recuperação', sub: 'Descanso, caminhada leve ou mobilidade' };
export const defaultCardio = () => ({ name: 'Cardio leve', goals: 'Bicicleta ou esteira · 30–40 min, intensidade leve a moderada', targetMin: 35 });

export const defaultTemplates = () => ({
  strength: defaultStrength(),
  run: {
    A: { ...RUN_NAMES.A, targetMin: 30, targetKm: 4 },
    B: { ...RUN_NAMES.B, warmupMin: 10, intervals: 6, workSec: 60, recSec: 90, cooldownMin: 5, targetPaceSec: null },
  },
  cardio: defaultCardio(),
});

// Orientações da ficha, exibidas no Plano semanal
export const FICHA_GUIDE = {
  intensity: [
    ['Exercícios principais', '2–3 min de descanso'],
    ['Exercícios isoladores', '60–90 s de descanso'],
    ['Séries de aquecimento', '1–3, conforme o exercício'],
    ['Falha muscular', 'De preferência só nas últimas séries dos isoladores'],
    ['Esforço nos principais', 'Deixe 1–2 repetições em reserva (RIR)'],
    ['Progressão', 'Aumente repetições até o topo da faixa; depois suba a carga e volte ao início da faixa'],
  ],
  progression: ['Semana 1: 30 kg × 8', 'Semana 2: 30 kg × 9', 'Semana 3: 30 kg × 10', 'Semana 4: aumente a carga e volte para 8 repetições'],
  recommendations: [
    ['Proteína', 'Cerca de 1,6–2,2 g por kg de peso corporal ao dia'],
    ['Sono', '7–9 horas por noite'],
    ['Creatina', '3–5 g por dia, todos os dias'],
    ['Alimentação', 'Calorias suficientes para sustentar o ganho de massa'],
    ['Recuperação', 'Com fadiga persistente e queda de desempenho, reduza o volume ou faça uma semana de descarga'],
  ],
  rotation: 'Para equilibrar os grupos musculares a longo prazo, você pode alternar a ordem dos treinos de uma semana para a outra (por exemplo, começar pelo C).',
};

// Frases da Grécia Antiga exibidas na tela inicial
export const GREEK_QUOTES = [
  ['Conhece-te a ti mesmo.', 'Templo de Apolo em Delfos'],
  ['Nada em excesso.', 'Templo de Apolo em Delfos'],
  ['Somos o que fazemos repetidamente.', 'Inspirado em Aristóteles'],
  ['Ninguém se banha duas vezes no mesmo rio.', 'Heráclito'],
  ['A disciplina é a mãe da vitória.', 'Provérbio espartano'],
  ['Volte com o escudo ou sobre ele.', 'Mães espartanas'],
  ['O começo é a metade do todo.', 'Pitágoras'],
];

export const defaultProfile = () => ({
  name: '', sex: '', birthYear: '', heightCm: '', weightKg: '',
  experience: 'iniciante', goal: 'condicionamento', startDate: todayISO(),
});

export const GOALS = [
  ['emagrecimento', 'Emagrecimento'],
  ['hipertrofia', 'Hipertrofia'],
  ['condicionamento', 'Condicionamento físico'],
  ['corrida', 'Melhoria da corrida'],
  ['recomposicao', 'Recomposição corporal'],
];
export const LEVELS = [['iniciante', 'Iniciante'], ['intermediario', 'Intermediário'], ['avancado', 'Avançado']];
export const MODALITIES = [['rua', 'Rua'], ['esteira', 'Esteira'], ['pista', 'Pista'], ['parque', 'Parque']];
export const MEASURES = [
  ['peito', 'Peito'], ['cintura', 'Cintura'], ['abdomen', 'Abdômen'], ['quadril', 'Quadril'],
  ['bracoD', 'Braço dir.'], ['bracoE', 'Braço esq.'], ['coxaD', 'Coxa dir.'], ['coxaE', 'Coxa esq.'],
  ['panturrilha', 'Panturrilha'],
];
export const REST_ACTIVITIES = [
  ['descanso', 'Descanso total'], ['caminhada', 'Caminhada leve'], ['mobilidade', 'Mobilidade'],
  ['alongamento', 'Alongamento'], ['outra', 'Outra atividade'],
];
export const PAIN_AREAS = [
  ['joelho', 'Joelho'], ['tornozelo', 'Tornozelo/pé'], ['canela', 'Canela'], ['quadril', 'Quadril'],
  ['lombar', 'Lombar'], ['ombro', 'Ombro'], ['cotovelo', 'Cotovelo/punho'], ['outra', 'Outra'],
];
export const POSES = [['frente', 'Frente'], ['lado', 'Lado'], ['costas', 'Costas']];
