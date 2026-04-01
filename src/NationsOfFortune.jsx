import { useState, useCallback } from 'react';
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer
} from 'recharts';

// ─── Constants ─────────────────────────────────────────────────────────────
const GROUP_SIZE = 5;
const TOTAL_ROUNDS = 22;
const BASE_INCOME = 10;
const SURVIVAL_TAX = 3;
const OPTIMAL_INVESTMENT_LOW = 15;
const OPTIMAL_INVESTMENT_HIGH = 25;
const MULTIPLIER_START = 2.5;
const MULTIPLIER_FLOOR = 1.0;
const MULTIPLIER_STABLE_CAP = 3.0;
const MILITARY_DECAY_RATE = 0.25;
const PLUNDER_DESTRUCTION = 0.30;
const BANKRUPTCY_BAILOUT = 5;
const BANKRUPTCY_LIFESTYLE_PENALTY = 0.50;
const BANKRUPTCY_MILITARY_PENALTY = 0.50;
const BANKRUPTCY_EFFICIENCY_PENALTY = 0.75;
const BANKRUPTCY_PENALTY_DURATION = 3;
const LIFESTYLE_VP_MULTIPLIER = 3;
const SURVIVAL_BONUS_VP = 10;
const ECONOMIC_LEADERSHIP_VP = [20, 10];
const MILITARY_SUPREMACY_VP = [20, 10];
const TIMER_DURATION = 45;

// ─── Lifestyle Data ─────────────────────────────────────────────────────────
const LIFESTYLE_LEVELS = [
  { level: 0, upgradeCost: 0, maintenance: 0, vpPerRound: 0 },
  { level: 1, upgradeCost: 2, maintenance: 1, vpPerRound: 3 },
  { level: 2, upgradeCost: 3, maintenance: 2, vpPerRound: 6 },
  { level: 3, upgradeCost: 4, maintenance: 3, vpPerRound: 9 },
  { level: 4, upgradeCost: 5, maintenance: 5, vpPerRound: 12 },
  { level: 5, upgradeCost: 7, maintenance: 7, vpPerRound: 15 },
];

function getUpgradeCost(level) {
  if (level < 0 || level > 5) return Infinity;
  return LIFESTYLE_LEVELS[level].upgradeCost;
}
function getMaintenanceCost(level) {
  return LIFESTYLE_LEVELS[level]?.maintenance ?? 0;
}
function getDowngradeRefund(currentLevel, targetLevel) {
  if (targetLevel >= currentLevel) return 0;
  const diff = LIFESTYLE_LEVELS[currentLevel].upgradeCost - LIFESTYLE_LEVELS[targetLevel].upgradeCost;
  return Math.floor(diff * 0.5);
}
function getVpPerRound(level) {
  return LIFESTYLE_LEVELS[level]?.vpPerRound ?? 0;
}

// ─── Sentiment ──────────────────────────────────────────────────────────────
function getSentiment(multiplier) {
  if (multiplier <= 1.3) return 'Depression';
  if (multiplier <= 1.7) return 'Recession';
  if (multiplier <= 2.3) return 'Stable Growth';
  if (multiplier <= 2.8) return 'Boom';
  return 'Overheating';
}
const SENTIMENT_COLORS = {
  Depression: '#ef4444',
  Recession: '#f97316',
  'Stable Growth': '#22c55e',
  Boom: '#3b82f6',
  Overheating: '#a855f7',
};

// ─── Economic Engine ─────────────────────────────────────────────────────────
function updateMultiplier(currentMultiplier, aggregateInvestment, instability, roundNumber, crashThreshold) {
  if (roundNumber <= 2) return { multiplier: 2.5, instability: 0, crashed: false };
  if (roundNumber === 3) return { multiplier: 1.0, instability: 0, crashed: true };
  if (roundNumber === 4) return { multiplier: 1.2, instability: 0, crashed: false };
  if (roundNumber === 5) return { multiplier: 2.0, instability: 0, crashed: false };

  let newMultiplier = currentMultiplier;
  let newInstability = instability;
  let crashed = false;
  const randomShock = (Math.random() - 0.5) * 0.30;

  if (aggregateInvestment < OPTIMAL_INVESTMENT_LOW) {
    const deficit = (OPTIMAL_INVESTMENT_LOW - aggregateInvestment) / OPTIMAL_INVESTMENT_LOW;
    newMultiplier -= 0.15 * deficit;
  } else if (aggregateInvestment <= OPTIMAL_INVESTMENT_HIGH) {
    const recoveryBonus = currentMultiplier < 1.8 ? 0.08 : 0.0;
    newMultiplier += 0.12 + recoveryBonus;
    newInstability = Math.max(0, newInstability - 0.5);
  } else {
    const excess = (aggregateInvestment - OPTIMAL_INVESTMENT_HIGH) / 10;
    newMultiplier += 0.25;
    newInstability += excess;
  }

  newMultiplier += randomShock;

  if (newInstability >= crashThreshold) {
    newMultiplier = currentMultiplier * 0.45;
    newInstability = 0;
    crashed = true;
  }

  newMultiplier = Math.max(MULTIPLIER_FLOOR, newMultiplier);
  if (!crashed) {
    newMultiplier = Math.min(MULTIPLIER_STABLE_CAP + 0.5, newMultiplier);
  }

  return { multiplier: newMultiplier, instability: newInstability, crashed };
}

// ─── Military ───────────────────────────────────────────────────────────────
function resolveAttack(attacker, defender) {
  const ratio = attacker.military / Math.max(defender.military, 0.1);
  const t = Math.min(1, Math.max(0, (ratio - 0.5) / 1.5));
  const attackerAttrition = attacker.military * (0.40 - 0.30 * t);
  const defenderAttrition = defender.military * (0.10 + 0.30 * t);
  attacker.military = Math.max(0, attacker.military - attackerAttrition);
  defender.military = Math.max(0, defender.military - defenderAttrition);
  let plunder = 0;
  if (ratio > 1.0) {
    const plunderRate = Math.min(0.15, 0.15 * (ratio - 1.0));
    const grossPlunder = defender.balance * plunderRate;
    plunder = grossPlunder * (1 - PLUNDER_DESTRUCTION);
    defender.balance -= grossPlunder;
    attacker.balance += plunder;
  }
  return { attackerAttrition, defenderAttrition, plunder, ratio };
}

// ─── Bankruptcy ──────────────────────────────────────────────────────────────
function resolveBankruptcy(player) {
  player.balance = BANKRUPTCY_BAILOUT;
  player.lifestyleLevel = Math.floor(player.lifestyleLevel * (1 - BANKRUPTCY_LIFESTYLE_PENALTY));
  player.military = Math.max(0, player.military * (1 - BANKRUPTCY_MILITARY_PENALTY));
  player.restructuringRoundsLeft = BANKRUPTCY_PENALTY_DURATION;
  player.bankruptcyCount += 1;
  player.neverBankrupt = false;
  if (player.reactiveState) player.reactiveState.hasBankrupted = true;
}

// ─── AI Profiles ─────────────────────────────────────────────────────────────
const AGENT_PROFILES = {
  hawk: {
    id: 'hawk', name: 'Ironhold', color: '#DC2626',
    description: 'A nation that values strength above all',
    economyBase: 0.15, militaryBase: 0.50, lifestyleBase: 0.10,
    maxLifestyle: 2, minLifestyle: 0,
    bustEconomyShift: -0.05, bustMilitaryShift: 0.10, bustLifestyleShift: -0.05,
    boomLifestyleShift: 0.05, overheatEconomyShift: -0.05, overheatMilitaryShift: 0.0,
    attackWillingness: 0.80,
    threatMilitaryResponse: 0.10,
    reciprocitySensitivity: 0.0,
    postBankruptcyMaxLifestyle: 1,
    austerityDelay: 0,
  },
  spender: {
    id: 'spender', name: 'Aurelia', color: '#EAB308',
    description: 'A nation that believes in living well',
    economyBase: 0.30, militaryBase: 0.05, lifestyleBase: 0.40,
    maxLifestyle: 5, minLifestyle: 1,
    bustEconomyShift: -0.10, bustMilitaryShift: 0.0, bustLifestyleShift: -0.15,
    boomLifestyleShift: 0.10, overheatEconomyShift: 0.0, overheatMilitaryShift: 0.0,
    attackWillingness: 0.0,
    threatMilitaryResponse: 0.05,
    reciprocitySensitivity: 0.1,
    postBankruptcyMaxLifestyle: 3,
    austerityDelay: 2,
  },
  banker: {
    id: 'banker', name: 'Valdris', color: '#9CA3AF',
    description: 'A nation that prizes stability and prudence',
    economyBase: 0.35, militaryBase: 0.10, lifestyleBase: 0.05,
    maxLifestyle: 1, minLifestyle: 0,
    bustEconomyShift: 0.05, bustMilitaryShift: 0.0, bustLifestyleShift: -0.05,
    boomEconomyShift: 0.05, overheatEconomyShift: -0.10, overheatMilitaryShift: 0.0,
    attackWillingness: 0.0,
    threatMilitaryResponse: 0.10,
    reciprocitySensitivity: 0.30,
    postBankruptcyMaxLifestyle: 0,
    austerityDelay: 0,
  },
  builder: {
    id: 'builder', name: 'Verdania', color: '#22C55E',
    description: 'A nation that invests in shared prosperity',
    economyBase: 0.55, militaryBase: 0.0, lifestyleBase: 0.15,
    maxLifestyle: 3, minLifestyle: 1,
    bustEconomyShift: 0.15, bustMilitaryShift: 0.0, bustLifestyleShift: -0.10,
    boomEconomyShift: 0.0, overheatEconomyShift: -0.25, overheatMilitaryShift: 0.05,
    attackWillingness: 0.0,
    threatMilitaryResponse: 0.20,
    reciprocitySensitivity: 0.15,
    postBankruptcyMaxLifestyle: 2,
    austerityDelay: 0,
  },
};

function createReactiveState() {
  return {
    wasAttackedLastRound: false,
    attackedBy: null,
    threatLevel: 0,
    hasBankrupted: false,
    bankruptcyRound: null,
    roundsInBust: 0,
    roundsInOverheat: 0,
    cooperationMemory: [],
    grievance: {},
  };
}

function updateReactiveState(agent, sentiment, lastRoundEvents, lastRoundAllocations) {
  const rs = agent.reactiveState;
  const attackOnMe = lastRoundEvents?.attacks?.find(a => a.defenderId === agent.id);
  rs.wasAttackedLastRound = !!attackOnMe;
  if (attackOnMe) {
    rs.attackedBy = attackOnMe.attackerId;
    rs.threatLevel = 3;
    rs.grievance[attackOnMe.attackerId] = (rs.grievance[attackOnMe.attackerId] || 0) + 1;
  }
  if (rs.threatLevel > 0 && !attackOnMe) rs.threatLevel--;

  if (sentiment === 'Depression' || sentiment === 'Recession') {
    rs.roundsInBust++;
    rs.roundsInOverheat = 0;
  } else if (sentiment === 'Overheating') {
    rs.roundsInOverheat++;
    rs.roundsInBust = 0;
  } else {
    rs.roundsInBust = 0;
    rs.roundsInOverheat = 0;
  }

  if (lastRoundAllocations && lastRoundAllocations.length > 0) {
    const avgEconPct = lastRoundAllocations.reduce((sum, p) => sum + (p.economyPct || 0), 0) / lastRoundAllocations.length;
    rs.cooperationMemory.push(avgEconPct);
    if (rs.cooperationMemory.length > 3) rs.cooperationMemory.shift();
  }
}

function computeAgentDecision(agent, gameState, lastRoundEvents, allPlayers) {
  updateReactiveState(agent, gameState.sentiment, lastRoundEvents, gameState.lastRoundAllocations);

  const available = agent.balance;
  if (available <= 0) return { economy: 0, military: 0, lifestyle: 0, reserves: 0, attackTarget: null, lifestyleAction: 'maintain' };

  const sentiment = gameState.sentiment;
  const isBust = sentiment === 'Depression' || sentiment === 'Recession';
  const isBoom = sentiment === 'Boom';
  const isOverheating = sentiment === 'Overheating';
  const rs = agent.reactiveState;
  const p = agent.profile;

  let econPct = p.economyBase;
  let milPct = p.militaryBase;
  let lifestylePct = p.lifestyleBase;

  if (isBust) {
    econPct += p.bustEconomyShift || 0;
    milPct += p.bustMilitaryShift || 0;
    lifestylePct += p.bustLifestyleShift || 0;
  }
  if (isBoom) {
    econPct += p.boomEconomyShift || 0;
    lifestylePct += p.boomLifestyleShift || 0;
  }
  if (isOverheating) {
    econPct += p.overheatEconomyShift || 0;
    milPct += p.overheatMilitaryShift || 0;
  }

  // Threat response
  if (rs.threatLevel > 0) {
    const boost = p.threatMilitaryResponse || 0.15;
    milPct += boost;
    econPct -= boost * 0.6;
  }

  // Reciprocity
  if (p.reciprocitySensitivity > 0 && rs.cooperationMemory.length >= 2) {
    const groupAvg = rs.cooperationMemory.reduce((a, b) => a + b, 0) / rs.cooperationMemory.length;
    const pull = (groupAvg - econPct) * p.reciprocitySensitivity;
    econPct += pull;
  }

  // Builder: betrayal memory
  if (p.id === 'builder') {
    const totalGrievances = Object.values(rs.grievance).reduce((a, b) => a + b, 0);
    if (totalGrievances >= 2) milPct = Math.max(milPct, 0.10);
    // Cooperation tracking
    if (rs.cooperationMemory.length >= 2) {
      const groupAvg = rs.cooperationMemory.reduce((a, b) => a + b, 0) / rs.cooperationMemory.length;
      if (groupAvg < 0.20) econPct = Math.min(econPct, 0.40);
      else if (groupAvg > 0.30) econPct = Math.max(econPct, 0.55);
    }
    // Overheating response
    if (isOverheating || rs.roundsInOverheat >= 1) {
      econPct = Math.min(econPct, 0.28);
      // build minimal deterrence if nobody has military
      const anyMilitary = allPlayers.some(p2 => p2.id !== agent.id && p2.military > 5);
      if (agent.military === 0 && anyMilitary) milPct = Math.max(milPct, 0.10);
    }
    // Post-crash deployment
    if (isBust && agent.balance > 15 && rs.roundsInBust <= 3) {
      econPct = Math.max(econPct, 0.70);
    }
  }

  // Spender: delayed austerity
  if (p.id === 'spender' && isBust) {
    if (rs.roundsInBust < 2 && agent.balance > 8) {
      lifestylePct = p.lifestyleBase;
    }
    if (agent.balance <= 8) {
      lifestylePct = -0.1;
    }
  }

  // Banker: post-crash opportunism
  if (p.id === 'banker') {
    if (isBust && agent.balance > 30) econPct = Math.max(econPct, 0.45);
    if (rs.roundsInOverheat >= 2) {
      econPct -= 0.15;
    }
  }

  // Hawk: threat escalation (arms race)
  if (p.id === 'hawk') {
    const maxEnemyMil = Math.max(...allPlayers.filter(p2 => p2.id !== agent.id).map(p2 => p2.military), 0);
    if (maxEnemyMil > agent.military * 0.60) milPct += 0.10;
    if (rs.hasBankrupted) {
      milPct = Math.min(milPct, 0.35);
    }
  }

  // Add noise
  econPct += (Math.random() - 0.5) * 0.10;
  milPct += (Math.random() - 0.5) * 0.05;
  lifestylePct += (Math.random() - 0.5) * 0.08;

  // Clamp
  econPct = Math.max(0, Math.min(0.80, econPct));
  milPct = Math.max(0, Math.min(0.70, milPct));
  lifestylePct = Math.max(-0.2, Math.min(0.50, lifestylePct));

  const total = econPct + milPct + Math.max(0, lifestylePct);
  if (total > 0.95) {
    const scale = 0.95 / total;
    econPct *= scale;
    milPct *= scale;
    lifestylePct *= scale;
  }

  let economy = Math.max(0, Math.round(available * econPct));
  let military = Math.max(0, Math.round(available * milPct));

  // Lifestyle action
  let lifestyleAction = 'maintain';
  let lifestyle = 0;
  const maxLifestyle = rs.hasBankrupted
    ? (p.postBankruptcyMaxLifestyle ?? p.maxLifestyle)
    : p.maxLifestyle;

  const shouldDowngrade = lifestylePct < 0 ||
    (isBust && (p.bustLifestyleShift ?? 0) < -0.1
      && agent.lifestyleLevel > (p.minLifestyle || 0)
      && (rs.roundsInBust >= (p.austerityDelay || 0) || agent.balance <= 8));

  if (shouldDowngrade && agent.lifestyleLevel > (p.minLifestyle || 0)) {
    lifestyleAction = 'downgrade';
    lifestyle = 0;
  } else {
    const nextCost = getUpgradeCost(agent.lifestyleLevel + 1);
    const lifestyleTokens = Math.round(available * Math.max(0, lifestylePct));
    if (lifestyleTokens >= nextCost && agent.lifestyleLevel < maxLifestyle) {
      lifestyleAction = 'upgrade';
      lifestyle = nextCost;
    }
  }

  let reserves = available - economy - military - lifestyle;
  if (reserves < 0) {
    economy = Math.max(0, economy + reserves);
    reserves = 0;
  }

  // Attack targeting
  let attackTarget = null;
  if (p.attackWillingness > 0 && agent.military > 3 && Math.random() < p.attackWillingness) {
    const restructuring = allPlayers.filter(p2 => p2.id !== agent.id && p2.restructuringRoundsLeft > 0);
    const rs2 = agent.reactiveState;
    const grudgeTargets = allPlayers.filter(p2 =>
      p2.id !== agent.id && (rs2.grievance[p2.id] || 0) >= 1 && p2.military < agent.military
    );
    const weakest = allPlayers
      .filter(p2 => p2.id !== agent.id && p2.military < agent.military)
      .sort((a, b) => a.military - b.military);

    if (restructuring.length > 0) attackTarget = restructuring[0].id;
    else if (grudgeTargets.length > 0 && (rs2.grievance[grudgeTargets[0].id] || 0) >= 2) attackTarget = grudgeTargets[0].id;
    else if (weakest.length > 0) attackTarget = weakest[0].id;
  }

  return { economy, military, lifestyle, reserves, attackTarget, lifestyleAction };
}

// ─── Player Colors ────────────────────────────────────────────────────────────
const PLAYER_COLOR = '#3B82F6';

// ─── Initial State ─────────────────────────────────────────────────────────────
function createInitialState(playerName, nationName) {
  const crashThreshold = 8 + Math.floor(Math.random() * 5);
  return {
    round: 0,
    phase: 'allocation',
    multiplier: 2.5,
    instability: 0,
    crashThreshold,
    sentiment: 'Boom',
    crashed: false,
    lastCrashRound: null,
    players: [
      {
        id: 0, name: playerName, nationName, isHuman: true,
        balance: 10, military: 0, lifestyleLevel: 0,
        totalEconomyContribution: 0, totalVP: 0, lifestyleVP: 0,
        neverBankrupt: true, bankruptcyCount: 0, restructuringRoundsLeft: 0,
        profile: null, reactiveState: null,
      },
      {
        id: 1, name: 'Ironhold', nationName: 'Ironhold', isHuman: false,
        balance: 10, military: 0, lifestyleLevel: 0,
        totalEconomyContribution: 0, totalVP: 0, lifestyleVP: 0,
        neverBankrupt: true, bankruptcyCount: 0, restructuringRoundsLeft: 0,
        profile: AGENT_PROFILES.hawk, reactiveState: createReactiveState(),
      },
      {
        id: 2, name: 'Aurelia', nationName: 'Aurelia', isHuman: false,
        balance: 10, military: 0, lifestyleLevel: 0,
        totalEconomyContribution: 0, totalVP: 0, lifestyleVP: 0,
        neverBankrupt: true, bankruptcyCount: 0, restructuringRoundsLeft: 0,
        profile: AGENT_PROFILES.spender, reactiveState: createReactiveState(),
      },
      {
        id: 3, name: 'Valdris', nationName: 'Valdris', isHuman: false,
        balance: 10, military: 0, lifestyleLevel: 0,
        totalEconomyContribution: 0, totalVP: 0, lifestyleVP: 0,
        neverBankrupt: true, bankruptcyCount: 0, restructuringRoundsLeft: 0,
        profile: AGENT_PROFILES.banker, reactiveState: createReactiveState(),
      },
      {
        id: 4, name: 'Verdania', nationName: 'Verdania', isHuman: false,
        balance: 10, military: 0, lifestyleLevel: 0,
        totalEconomyContribution: 0, totalVP: 0, lifestyleVP: 0,
        neverBankrupt: true, bankruptcyCount: 0, restructuringRoundsLeft: 0,
        profile: AGENT_PROFILES.builder, reactiveState: createReactiveState(),
      },
    ],
    history: [],
    eventLog: [],
    lastRoundAllocations: null,
    lastRoundEvents: null,
    pendingHumanAllocation: null,
    debugLogs: [],
  };
}

function getPlayerColor(player) {
  if (player.isHuman) return PLAYER_COLOR;
  return player.profile?.color || '#9CA3AF';
}

function getArchetype(humanPlayer, history) {
  const myHistory = history.map(r => r.allocations?.find(a => a.playerId === 0)).filter(Boolean);
  if (myHistory.length === 0) return 'Neutral';
  const avgEcon = myHistory.reduce((s, a) => s + (a.economyPct || 0), 0) / myHistory.length;
  const avgMil = myHistory.reduce((s, a) => s + (a.militaryPct || 0), 0) / myHistory.length;
  const avgLife = myHistory.reduce((s, a) => s + (a.lifestylePct || 0), 0) / myHistory.length;

  if (avgMil > 0.30) return 'Hawk';
  if (avgLife > 0.30) return 'Spender';
  if (avgEcon > 0.45) return 'Builder';
  return 'Banker';
}

// ─── Deep Clone Helper ─────────────────────────────────────────────────────────
function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// ─── Main Game Logic ──────────────────────────────────────────────────────────
function pn(num) { return typeof num === 'number' ? +num.toFixed(2) : num; } // pretty number

function processRound(state, humanAllocation) {
  const gs = deepClone(state);
  const round = gs.round;
  const events = [];
  const attacks = [];
  const log = { round, phases: {} };

  // Phase 1: Income
  const preIncome = gs.players.map(p => ({ id: p.id, name: p.name, balance: pn(p.balance) }));
  gs.players.forEach(p => { p.balance += BASE_INCOME; });
  log.phases.income = {
    baseIncome: BASE_INCOME,
    before: preIncome,
    after: gs.players.map(p => ({ id: p.id, balance: pn(p.balance) })),
  };

  // Phase 2: Deductions
  const preDeduct = gs.players.map(p => ({ id: p.id, balance: pn(p.balance) }));
  gs.players.forEach(p => {
    const maintenance = getMaintenanceCost(p.lifestyleLevel);
    p.balance -= (SURVIVAL_TAX + maintenance);
  });
  log.phases.deductions = {
    before: preDeduct,
    deductions: gs.players.map(p => ({
      id: p.id, name: p.name,
      survivalTax: SURVIVAL_TAX,
      maintenance: getMaintenanceCost(p.lifestyleLevel),
      lifestyleLevel: p.lifestyleLevel,
      balanceAfter: pn(p.balance),
    })),
  };

  // Phase 3: Allocations
  const allAllocations = [];

  // Human
  const human = gs.players[0];
  let humanEcon, humanMil, humanLifestyle, humanReserves, humanLifestyleAction, humanAttackTarget;
  if (human.balance <= 0) {
    humanEcon = 0; humanMil = 0; humanLifestyle = 0; humanReserves = 0;
    humanLifestyleAction = 'maintain'; humanAttackTarget = null;
  } else {
    humanEcon = humanAllocation.economy;
    humanMil = humanAllocation.military;
    humanLifestyle = humanAllocation.lifestyle;
    humanReserves = Math.max(0, human.balance - humanEcon - humanMil - humanLifestyle);
    humanLifestyleAction = humanAllocation.lifestyleAction;
    humanAttackTarget = humanAllocation.attackTarget;
  }

  // Apply human lifestyle action
  if (humanLifestyleAction === 'upgrade' && human.lifestyleLevel < 5) {
    const cost = getUpgradeCost(human.lifestyleLevel + 1);
    if (humanLifestyle >= cost) {
      human.lifestyleLevel++;
      human.balance -= cost;
      events.push(`${human.name} upgraded to Lifestyle ${human.lifestyleLevel}`);
    }
  } else if (humanLifestyleAction === 'downgrade' && human.lifestyleLevel > 0) {
    const refund = getDowngradeRefund(human.lifestyleLevel, human.lifestyleLevel - 1);
    human.lifestyleLevel--;
    human.balance += refund;
    events.push(`${human.name} downgraded to Lifestyle ${human.lifestyleLevel}`);
  }

  human.balance -= humanMil;
  human.balance -= humanEcon;

  const humanAvailableStart = Math.max(0, human.balance + humanMil + humanEcon + (humanLifestyleAction === 'upgrade' ? getUpgradeCost(human.lifestyleLevel) : 0));

  allAllocations.push({
    playerId: 0,
    economy: humanEcon,
    military: humanMil,
    lifestyle: humanLifestyle,
    reserves: humanReserves,
    lifestyleAction: humanLifestyleAction,
    attackTarget: humanAttackTarget,
    economyPct: humanAvailableStart > 0 ? humanEcon / humanAvailableStart : 0,
    militaryPct: humanAvailableStart > 0 ? humanMil / humanAvailableStart : 0,
    lifestylePct: humanAvailableStart > 0 ? humanLifestyle / humanAvailableStart : 0,
  });
  if (humanAttackTarget !== null && humanAttackTarget !== undefined) {
    attacks.push({ attackerId: 0, defenderId: humanAttackTarget });
  }

  // AI agents
  for (let i = 1; i < gs.players.length; i++) {
    const agent = gs.players[i];
    if (agent.balance <= 0) {
      allAllocations.push({ playerId: agent.id, economy: 0, military: 0, lifestyle: 0, reserves: 0, lifestyleAction: 'maintain', attackTarget: null, economyPct: 0, militaryPct: 0, lifestylePct: 0 });
      continue;
    }
    const available = agent.balance;
    const decision = computeAgentDecision(agent, gs, gs.lastRoundEvents, gs.players);

    // Apply lifestyle
    if (decision.lifestyleAction === 'upgrade' && agent.lifestyleLevel < 5) {
      const cost = getUpgradeCost(agent.lifestyleLevel + 1);
      agent.lifestyleLevel++;
      agent.balance -= cost;
      events.push(`${agent.name} upgraded to Lifestyle ${agent.lifestyleLevel}`);
    } else if (decision.lifestyleAction === 'downgrade' && agent.lifestyleLevel > 0) {
      const refund = getDowngradeRefund(agent.lifestyleLevel, agent.lifestyleLevel - 1);
      agent.lifestyleLevel--;
      agent.balance += refund;
      events.push(`${agent.name} downgraded to Lifestyle ${agent.lifestyleLevel}`);
    }

    agent.balance -= decision.military;
    agent.balance -= decision.economy;

    allAllocations.push({
      playerId: agent.id,
      economy: decision.economy,
      military: decision.military,
      lifestyle: decision.lifestyle,
      reserves: decision.reserves,
      lifestyleAction: decision.lifestyleAction,
      attackTarget: decision.attackTarget,
      economyPct: available > 0 ? decision.economy / available : 0,
      militaryPct: available > 0 ? decision.military / available : 0,
      lifestylePct: available > 0 ? decision.lifestyle / available : 0,
    });
    if (decision.attackTarget !== null && decision.attackTarget !== undefined) {
      attacks.push({ attackerId: agent.id, defenderId: decision.attackTarget });
    }
  }

  // Log Phase 3: Allocations
  log.phases.allocations = allAllocations.map(a => {
    const player = gs.players.find(p => p.id === a.playerId);
    const entry = {
      id: a.playerId,
      name: player?.name,
      isHuman: player?.isHuman,
      economy: a.economy,
      military: a.military,
      lifestyle: a.lifestyle,
      reserves: a.reserves,
      lifestyleAction: a.lifestyleAction,
      attackTarget: a.attackTarget,
      economyPct: pn(a.economyPct),
    };
    if (!player?.isHuman && player?.reactiveState) {
      const rs = player.reactiveState;
      entry.reactiveState = {
        threatLevel: rs.threatLevel,
        roundsInBust: rs.roundsInBust,
        roundsInOverheat: rs.roundsInOverheat,
        hasBankrupted: rs.hasBankrupted,
        cooperationMemory: rs.cooperationMemory.map(pn),
        grievance: rs.grievance,
      };
    }
    return entry;
  });

  // Phase 4: Economic Resolution
  const poolTotal = allAllocations.reduce((s, a) => s + a.economy, 0);
  const poolReturn = poolTotal * gs.multiplier;
  const perPlayerReturn = poolReturn / GROUP_SIZE;
  const multBefore = gs.multiplier;
  const instBefore = gs.instability;

  gs.players.forEach(p => {
    const alloc = allAllocations.find(a => a.playerId === p.id);
    if (alloc) p.totalEconomyContribution += alloc.economy;
    const ret = p.restructuringRoundsLeft > 0
      ? perPlayerReturn * BANKRUPTCY_EFFICIENCY_PENALTY
      : perPlayerReturn;
    p.balance += ret;
  });

  // Update multiplier
  const { multiplier: newMult, instability: newInst, crashed } = updateMultiplier(
    gs.multiplier, poolTotal, gs.instability, round, gs.crashThreshold
  );
  gs.multiplier = newMult;
  gs.instability = newInst;
  gs.crashed = crashed;
  if (crashed) {
    gs.lastCrashRound = round;
    events.push('CRASH: Economy collapsed!');
  }
  gs.sentiment = getSentiment(newMult);

  log.phases.economy = {
    poolTotal,
    poolReturn: pn(poolReturn),
    perPlayerReturn: pn(perPlayerReturn),
    multiplierBefore: pn(multBefore),
    multiplierAfter: pn(newMult),
    instabilityBefore: pn(instBefore),
    instabilityAfter: pn(newInst),
    crashThreshold: gs.crashThreshold,
    crashed,
    sentiment: gs.sentiment,
    optimalBand: `${OPTIMAL_INVESTMENT_LOW}–${OPTIMAL_INVESTMENT_HIGH}`,
    returns: gs.players.map(p => ({
      id: p.id, name: p.name,
      inRestructuring: p.restructuringRoundsLeft > 0,
      returned: pn(p.restructuringRoundsLeft > 0 ? perPlayerReturn * BANKRUPTCY_EFFICIENCY_PENALTY : perPlayerReturn),
      balanceAfter: pn(p.balance),
    })),
  };

  if (round === 3) events.push('GLOBAL FINANCIAL CRISIS! Markets crash worldwide.');
  if (round === 5) events.push('The crisis has passed. Your nation\'s fate is now in your hands.');

  // Phase 5: Military
  const preMilitary = gs.players.map(p => ({ id: p.id, military: pn(p.military) }));
  gs.players.forEach(p => {
    const alloc = allAllocations.find(a => a.playerId === p.id);
    p.military = Math.max(0, p.military * (1 - MILITARY_DECAY_RATE));
    if (alloc) p.military += alloc.military;
  });

  // Sort attacks by attacker strength (strongest first)
  attacks.sort((a, b) => {
    const atA = gs.players.find(p => p.id === a.attackerId)?.military ?? 0;
    const atB = gs.players.find(p => p.id === b.attackerId)?.military ?? 0;
    return atB - atA;
  });

  const attackResults = [];
  attacks.forEach(atk => {
    const attacker = gs.players.find(p => p.id === atk.attackerId);
    const defender = gs.players.find(p => p.id === atk.defenderId);
    if (!attacker || !defender) return;
    const result = resolveAttack(attacker, defender);
    attackResults.push({ ...atk, ...result });
    events.push(`${attacker.name} attacked ${defender.name}! (ratio: ${result.ratio.toFixed(2)}, plunder: ${result.plunder.toFixed(1)})`);
  });

  log.phases.military = {
    decayRate: MILITARY_DECAY_RATE,
    beforeDecay: preMilitary,
    afterDecay: gs.players.map(p => ({ id: p.id, name: p.name, military: pn(p.military) })),
    attacks: attackResults.map(r => ({
      attacker: gs.players.find(p => p.id === r.attackerId)?.name,
      defender: gs.players.find(p => p.id === r.defenderId)?.name,
      ratio: pn(r.ratio),
      attackerAttrition: pn(r.attackerAttrition),
      defenderAttrition: pn(r.defenderAttrition),
      plunder: pn(r.plunder),
    })),
  };

  // Phase 6: Bankruptcy
  const bankruptcies = [];
  gs.players.forEach(p => {
    if (p.restructuringRoundsLeft > 0) p.restructuringRoundsLeft--;
    if (p.balance <= 0) {
      bankruptcies.push({ id: p.id, name: p.name, balanceBefore: pn(p.balance) });
      resolveBankruptcy(p);
      events.push(`${p.name} went BANKRUPT and received bailout!`);
    }
  });
  log.phases.bankruptcy = bankruptcies.length > 0
    ? bankruptcies.map(b => ({ ...b, bailout: BANKRUPTCY_BAILOUT }))
    : 'none';

  // Phase 7: VP
  gs.players.forEach(p => {
    const vp = getVpPerRound(p.lifestyleLevel);
    p.totalVP += vp;
    p.lifestyleVP = (p.lifestyleVP || 0) + vp;
  });

  log.phases.vp = gs.players.map(p => ({
    id: p.id, name: p.name,
    lifestyleLevel: p.lifestyleLevel,
    vpThisRound: getVpPerRound(p.lifestyleLevel),
    totalVP: p.totalVP,
  }));

  log.endState = gs.players.map(p => ({
    id: p.id, name: p.name,
    balance: pn(p.balance),
    military: pn(p.military),
    lifestyleLevel: p.lifestyleLevel,
    totalVP: p.totalVP,
    restructuringRoundsLeft: p.restructuringRoundsLeft,
    neverBankrupt: p.neverBankrupt,
    totalEconomyContribution: p.totalEconomyContribution,
  }));

  // Record allocations for next round
  gs.lastRoundAllocations = allAllocations.map(a => ({
    playerId: a.playerId,
    economyPct: a.economyPct,
  }));
  gs.lastRoundEvents = { attacks: attackResults };

  // History entry
  gs.history.push({
    round,
    multiplier: gs.multiplier,
    sentiment: gs.sentiment,
    instability: gs.instability,
    crashed,
    poolTotal,
    allocations: allAllocations,
    playerSnapshots: gs.players.map(p => ({
      id: p.id,
      balance: p.balance,
      military: p.military,
      lifestyleLevel: p.lifestyleLevel,
      totalVP: p.totalVP,
      restructuringRoundsLeft: p.restructuringRoundsLeft,
    })),
  });

  // Event log (keep last 20)
  gs.eventLog = [...gs.eventLog, ...events].slice(-20);

  // Debug log
  log.events = events;
  gs.debugLogs = [...(gs.debugLogs || []), log];

  return gs;
}

// ─── End Game VP Calculation ──────────────────────────────────────────────────
function computeFinalVP(players, history) {
  const result = players.map(p => {
    const lifestyleVP = p.lifestyleVP || 0;
    const reserveVP = Math.floor(Math.max(0, p.balance));
    const survivalBonus = p.neverBankrupt ? SURVIVAL_BONUS_VP : 0;
    return {
      id: p.id, name: p.name,
      lifestyleVP, reserveVP, survivalBonus,
      econLeadershipVP: 0, milSupremacyVP: 0,
      totalEconomyContribution: p.totalEconomyContribution,
      military: p.military,
      baseVP: lifestyleVP, reserveVP, survivalBonus,
    };
  });

  // Economic leadership
  const byEcon = [...result].sort((a, b) => b.totalEconomyContribution - a.totalEconomyContribution);
  if (byEcon[0]) byEcon[0].econLeadershipVP = ECONOMIC_LEADERSHIP_VP[0];
  if (byEcon[1]) byEcon[1].econLeadershipVP = ECONOMIC_LEADERSHIP_VP[1];

  // Military supremacy
  const byMil = [...result].sort((a, b) => b.military - a.military);
  if (byMil[0]) byMil[0].milSupremacyVP = MILITARY_SUPREMACY_VP[0];
  if (byMil[1]) byMil[1].milSupremacyVP = MILITARY_SUPREMACY_VP[1];

  result.forEach(r => {
    r.totalVP = r.lifestyleVP + r.reserveVP + r.survivalBonus + r.econLeadershipVP + r.milSupremacyVP;
  });

  return result.sort((a, b) => b.totalVP - a.totalVP);
}

// ─── UI Components ─────────────────────────────────────────────────────────────

function SentimentBadge({ sentiment }) {
  const color = SENTIMENT_COLORS[sentiment] || '#9CA3AF';
  return (
    <span className="px-2 py-0.5 rounded text-xs font-bold" style={{ backgroundColor: color + '33', color, border: `1px solid ${color}66` }}>
      {sentiment}
    </span>
  );
}

function PlayerFlag({ player, size = 'sm' }) {
  const color = getPlayerColor(player);
  const sz = size === 'sm' ? 'w-4 h-4' : 'w-6 h-6';
  return (
    <span className={`inline-block rounded-full ${sz} flex-shrink-0`} style={{ backgroundColor: color }} />
  );
}

function MilBar({ value, max = 20 }) {
  const pct = Math.min(100, (value / max) * 100);
  return (
    <div className="w-full bg-slate-700 rounded h-1.5">
      <div className="h-1.5 rounded bg-orange-400 transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}

// ─── Survey Screen ────────────────────────────────────────────────────────────

const SURVEY_QUESTIONS = [
  {
    id: 'econ_role',
    section: 'Economic Policy',
    text: 'The primary role of the state in the economy should be to:',
    type: 'radio',
    options: [
      { value: 1, label: 'Protect property rights and enforce contracts — markets allocate resources best' },
      { value: 2, label: 'Regulate markets to prevent monopolies and correct failures' },
      { value: 3, label: 'Actively steer investment toward social priorities' },
      { value: 4, label: 'Own and operate key industries in the public interest' },
    ],
  },
  {
    id: 'redistribution',
    section: 'Economic Policy',
    text: 'Redistributing wealth from higher to lower earners through taxation:',
    type: 'radio',
    options: [
      { value: 1, label: 'Undermines incentives and reduces overall prosperity' },
      { value: 2, label: 'Is acceptable in limited form to fund basic public services' },
      { value: 3, label: 'Is a necessary correction for unequal market outcomes' },
      { value: 4, label: 'Should be substantial — large inequalities are unjust' },
    ],
  },
  {
    id: 'public_goods',
    section: 'Economic Policy',
    text: 'Collective investment in shared infrastructure and public goods (education, health, transport):',
    type: 'radio',
    options: [
      { value: 1, label: 'Should be minimal — individuals and markets provide better' },
      { value: 2, label: 'Is warranted where markets clearly fail to provide them' },
      { value: 3, label: 'Should be the backbone of economic development strategy' },
      { value: 4, label: 'Should be the dominant form of national investment' },
    ],
  },
  {
    id: 'political_spectrum',
    section: 'Political Identity',
    text: 'On economic policy, I consider myself:',
    type: 'scale',
    scaleMin: 1, scaleMax: 7,
    scaleLabels: ['Far Left', 'Centre Left', 'Centre', 'Centre Right', 'Far Right'],
    labelPositions: [1, 2.5, 4, 5.5, 7],
  },
  {
    id: 'intl_trade',
    section: 'Political Identity',
    text: 'On international trade and globalisation, I lean toward:',
    type: 'radio',
    options: [
      { value: 1, label: 'Open borders and free trade — comparative advantage benefits all' },
      { value: 2, label: 'Managed trade with protections for strategic sectors' },
      { value: 3, label: 'Industrial policy and national champions over free trade' },
      { value: 4, label: 'Significant economic nationalism and import substitution' },
    ],
  },
  {
    id: 'military_spending',
    section: 'Political Identity',
    text: 'National security spending relative to social spending should:',
    type: 'radio',
    options: [
      { value: 1, label: 'Be substantially increased — security underpins everything else' },
      { value: 2, label: 'Be maintained at current levels alongside social programmes' },
      { value: 3, label: 'Be reduced to redirect funds toward welfare and development' },
      { value: 4, label: 'Be minimised — diplomacy and cooperation over military posture' },
    ],
  },
  {
    id: 'strategy_intent',
    section: 'Baseline Strategy',
    text: 'Going into this game, my instinct is to prioritise:',
    type: 'radio',
    options: [
      { value: 'economy', label: 'Investing heavily in the shared economy — rising tide lifts all boats' },
      { value: 'military', label: 'Building military strength — power protects prosperity' },
      { value: 'lifestyle', label: 'Maximising my nation\'s quality of life now' },
      { value: 'reserves', label: 'Accumulating reserves — prudence above all' },
    ],
  },
  {
    id: 'cooperation',
    section: 'Baseline Strategy',
    text: 'When others contribute less to shared goals, I tend to:',
    type: 'radio',
    options: [
      { value: 1, label: 'Maintain my contribution regardless — lead by example' },
      { value: 2, label: 'Slowly reduce my contribution to match the group norm' },
      { value: 3, label: 'Quickly mirror the group — I cooperate if others do' },
      { value: 4, label: 'Defect early — collective action rarely works' },
    ],
  },
  {
    id: 'risk',
    section: 'Baseline Strategy',
    text: 'When facing economic uncertainty, my preference is:',
    type: 'radio',
    options: [
      { value: 1, label: 'Build large reserves and wait — safety first' },
      { value: 2, label: 'Maintain steady investment and accept some volatility' },
      { value: 3, label: 'Counter-cyclically invest more — downturns are opportunities' },
      { value: 4, label: 'Aggressively expand while others are cautious' },
    ],
  },
];

function ScaleInput({ question, value, onChange }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-500 mb-1 px-0.5">
        {question.scaleLabels.map((label, i) => (
          <span key={i} className="text-center" style={{ width: `${100 / question.scaleLabels.length}%` }}>{label}</span>
        ))}
      </div>
      <input
        type="range"
        min={question.scaleMin}
        max={question.scaleMax}
        step={1}
        value={value ?? Math.ceil((question.scaleMin + question.scaleMax) / 2)}
        onChange={e => onChange(parseInt(e.target.value))}
        className="w-full accent-blue-500"
      />
      <div className="flex justify-between text-xs text-slate-600 mt-0.5 px-0.5">
        {Array.from({ length: question.scaleMax - question.scaleMin + 1 }, (_, i) => (
          <span key={i} className={`w-5 text-center ${(value ?? Math.ceil((question.scaleMin + question.scaleMax) / 2)) === i + question.scaleMin ? 'text-blue-400 font-bold' : ''}`}>
            {i + question.scaleMin}
          </span>
        ))}
      </div>
    </div>
  );
}

function SurveyScreen({ playerName, nationName, onComplete }) {
  // Pre-seed scale questions with their midpoint so they're considered answered by default
  const defaultAnswers = Object.fromEntries(
    SURVEY_QUESTIONS.filter(q => q.type === 'scale')
      .map(q => [q.id, Math.ceil((q.scaleMin + q.scaleMax) / 2)])
  );
  const [answers, setAnswers] = useState(defaultAnswers);
  const [currentSection, setCurrentSection] = useState(0);

  const sections = [...new Set(SURVEY_QUESTIONS.map(q => q.section))];
  const sectionQuestions = SURVEY_QUESTIONS.filter(q => q.section === sections[currentSection]);
  const isLastSection = currentSection === sections.length - 1;

  const sectionAnswered = sectionQuestions.every(q => answers[q.id] !== undefined);

  const handleAnswer = (id, value) => setAnswers(prev => ({ ...prev, [id]: value }));

  const handleNext = () => {
    if (isLastSection) {
      onComplete(answers);
    } else {
      setCurrentSection(s => s + 1);
      window.scrollTo(0, 0);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="max-w-2xl w-full">
        {/* Header */}
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-white mb-1 tracking-wide">Pre-Game Survey</h1>
          <p className="text-slate-400 text-sm">
            This survey captures your baseline political and strategic attitudes before you play.
            There are no right or wrong answers. Your responses are used for research purposes only.
          </p>
          <p className="text-slate-500 text-xs mt-2">Player: <span className="text-slate-300">{playerName}</span> · Nation: <span className="text-slate-300">{nationName}</span></p>
        </div>

        {/* Progress */}
        <div className="flex gap-1 mb-6">
          {sections.map((s, i) => (
            <div
              key={s}
              className={`flex-1 h-1 rounded-full transition-colors ${i < currentSection ? 'bg-blue-500' : i === currentSection ? 'bg-blue-400' : 'bg-slate-700'}`}
            />
          ))}
        </div>

        {/* Section Label */}
        <div className="mb-4">
          <span className="text-xs font-semibold uppercase tracking-widest px-2 py-1 rounded bg-slate-700 text-slate-400">
            {sections[currentSection]}
          </span>
          <span className="text-slate-600 text-xs ml-3">{currentSection + 1} of {sections.length}</span>
        </div>

        {/* Questions */}
        <div className="space-y-6 mb-8">
          {sectionQuestions.map(q => (
            <div key={q.id} className="bg-slate-800 border border-slate-700 rounded-xl p-5">
              <p className="text-white text-sm font-medium mb-4 leading-relaxed">{q.text}</p>

              {q.type === 'radio' && (
                <div className="space-y-2">
                  {q.options.map(opt => (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${answers[q.id] === opt.value ? 'border-blue-500 bg-blue-900/20' : 'border-slate-600 hover:border-slate-500 bg-slate-700/30'}`}
                    >
                      <input
                        type="radio"
                        name={q.id}
                        value={opt.value}
                        checked={answers[q.id] === opt.value}
                        onChange={() => handleAnswer(q.id, opt.value)}
                        className="mt-0.5 accent-blue-500 flex-shrink-0"
                      />
                      <span className="text-slate-300 text-sm leading-relaxed">{opt.label}</span>
                    </label>
                  ))}
                </div>
              )}

              {q.type === 'scale' && (
                <div className="px-2">
                  <ScaleInput
                    question={q}
                    value={answers[q.id]}
                    onChange={val => handleAnswer(q.id, val)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>

        <button
          onClick={handleNext}
          disabled={!sectionAnswered}
          className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl transition-colors text-sm"
        >
          {isLastSection ? 'COMPLETE SURVEY & START GAME' : `NEXT: ${sections[currentSection + 1]} →`}
        </button>
        {!sectionAnswered && (
          <p className="text-center text-slate-600 text-xs mt-2">Answer all questions to continue</p>
        )}
      </div>
    </div>
  );
}

function PreGameScreen({ onProceedToSurvey }) {
  const [playerName, setPlayerName] = useState('');
  const [nationName, setNationName] = useState('');
  const opponents = [
    { profile: AGENT_PROFILES.hawk, icon: '🦅' },
    { profile: AGENT_PROFILES.spender, icon: '💰' },
    { profile: AGENT_PROFILES.banker, icon: '🏦' },
    { profile: AGENT_PROFILES.builder, icon: '🏗️' },
  ];

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="max-w-2xl w-full">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-white mb-2 tracking-wide">NATIONS OF FORTUNE</h1>
          <p className="text-slate-400 text-sm max-w-lg mx-auto">
            You are a state ruler competing against 4 AI nations over 22 rounds. Allocate tokens across
            Economy, Military, Lifestyle, and Reserves. The economy is driven by collective behavior —
            cooperate to grow, defect to hoard. Survive crashes, outmaneuver rivals, and maximize your Victory Points.
          </p>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 mb-6">
          <h2 className="text-slate-300 text-sm font-semibold mb-4 uppercase tracking-widest">Your Nation</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-slate-400 text-xs mb-1 block">Ruler Name</label>
              <input
                className="w-full bg-slate-700 border border-slate-600 text-white rounded px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                value={playerName}
                onChange={e => setPlayerName(e.target.value)}
                placeholder="Your name"
              />
            </div>
            <div>
              <label className="text-slate-400 text-xs mb-1 block">Nation Name</label>
              <input
                className="w-full bg-slate-700 border border-slate-600 text-white rounded px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                value={nationName}
                onChange={e => setNationName(e.target.value)}
                placeholder="Your nation"
              />
            </div>
          </div>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 mb-6">
          <h2 className="text-slate-300 text-sm font-semibold mb-4 uppercase tracking-widest">Your Opponents</h2>
          <div className="grid grid-cols-2 gap-3">
            {opponents.map(({ profile, icon }) => (
              <div key={profile.id} className="flex items-start gap-3 p-3 bg-slate-700/50 rounded-lg">
                <span className="text-xl">{icon}</span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm" style={{ color: profile.color }}>{profile.name}</span>
                  </div>
                  <p className="text-slate-400 text-xs mt-0.5">{profile.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <button
          onClick={() => onProceedToSurvey(playerName || 'Player', nationName || 'Your Nation')}
          className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-colors text-lg tracking-wide"
        >
          CONTINUE TO SURVEY →
        </button>
      </div>
    </div>
  );
}

function EndGameScreen({ gameState, onRestart }) {
  const players = gameState.players;
  const history = gameState.history;
  const finalVP = computeFinalVP(players, history);
  const human = players.find(p => p.isHuman);
  const archetype = getArchetype(human, history);

  const multiplierData = history.map(r => ({ round: r.round, multiplier: +r.multiplier.toFixed(2) }));
  const vpData = history.map(r => {
    const entry = { round: r.round };
    players.forEach(p => {
      entry[p.name] = r.playerSnapshots.find(s => s.id === p.id)?.totalVP ?? 0;
    });
    return entry;
  });

  const humanAllocs = history.map(r => r.allocations?.find(a => a.playerId === 0)).filter(Boolean);
  const avgEcon = humanAllocs.length ? (humanAllocs.reduce((s, a) => s + (a.economyPct || 0), 0) / humanAllocs.length * 100).toFixed(0) : 0;
  const avgMil = humanAllocs.length ? (humanAllocs.reduce((s, a) => s + (a.militaryPct || 0), 0) / humanAllocs.length * 100).toFixed(0) : 0;
  const avgLife = humanAllocs.length ? (humanAllocs.reduce((s, a) => s + (a.lifestylePct || 0), 0) / humanAllocs.length * 100).toFixed(0) : 0;
  const avgRes = Math.max(0, 100 - avgEcon - avgMil - avgLife);

  const winner = finalVP[0];
  const humanFinal = finalVP.find(p => p.id === 0);
  const humanRank = finalVP.findIndex(p => p.id === 0) + 1;

  return (
    <div className="min-h-screen bg-slate-900 p-4">
      <div className="max-w-4xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">GAME OVER</h1>
          {winner.id === 0
            ? <p className="text-yellow-400 font-bold text-xl">🏆 YOU WIN!</p>
            : <p className="text-slate-400">Winner: <span className="font-bold text-white">{winner.name}</span> ({winner.totalVP} VP)</p>
          }
          <p className="text-slate-500 text-sm mt-1">You finished #{humanRank} with {humanFinal?.totalVP ?? 0} VP</p>
        </div>

        {/* VP Scoreboard */}
        <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 mb-6">
          <h2 className="text-slate-300 text-sm font-semibold mb-4 uppercase tracking-widest">Final Scoreboard</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-700">
                  <th className="text-left pb-2">#</th>
                  <th className="text-left pb-2">Nation</th>
                  <th className="text-right pb-2">Lifestyle VP</th>
                  <th className="text-right pb-2">Reserve VP</th>
                  <th className="text-right pb-2">Survival</th>
                  <th className="text-right pb-2">Econ Lead</th>
                  <th className="text-right pb-2">Military</th>
                  <th className="text-right pb-2 font-bold text-white">Total</th>
                </tr>
              </thead>
              <tbody>
                {finalVP.map((p, i) => {
                  const player = players.find(pl => pl.id === p.id);
                  const color = getPlayerColor(player);
                  return (
                    <tr key={p.id} className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-400">{i + 1}</td>
                      <td className="py-2">
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
                          <span style={{ color }}>{p.name}</span>
                        </div>
                      </td>
                      <td className="py-2 text-right text-slate-300">{p.lifestyleVP}</td>
                      <td className="py-2 text-right text-slate-300">{p.reserveVP}</td>
                      <td className="py-2 text-right text-green-400">{p.survivalBonus}</td>
                      <td className="py-2 text-right text-blue-400">{p.econLeadershipVP}</td>
                      <td className="py-2 text-right text-orange-400">{p.milSupremacyVP}</td>
                      <td className="py-2 text-right font-bold text-white">{p.totalVP}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Profile Summary */}
        <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 mb-6">
          <h2 className="text-slate-300 text-sm font-semibold mb-3 uppercase tracking-widest">Your Profile</h2>
          <p className="text-slate-300 text-sm mb-2">
            You spent <span className="text-blue-400 font-bold">{avgEcon}%</span> on Economy,{' '}
            <span className="text-orange-400 font-bold">{avgMil}%</span> on Military,{' '}
            <span className="text-yellow-400 font-bold">{avgLife}%</span> on Lifestyle,{' '}
            <span className="text-green-400 font-bold">{avgRes}%</span> on Reserves.
          </p>
          <p className="text-slate-400 text-sm">Closest archetype: <span className="text-white font-bold">{archetype}</span></p>
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <h3 className="text-slate-400 text-xs uppercase tracking-wider mb-3">Economic Multiplier</h3>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={multiplierData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="round" tick={{ fill: '#64748b', fontSize: 10 }} />
                <YAxis domain={[0.5, 3.5]} tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#e2e8f0', fontSize: 11 }} />
                <Line type="monotone" dataKey="multiplier" stroke="#3b82f6" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <h3 className="text-slate-400 text-xs uppercase tracking-wider mb-3">VP Accumulation</h3>
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={vpData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="round" tick={{ fill: '#64748b', fontSize: 10 }} />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#e2e8f0', fontSize: 11 }} />
                {players.map(p => (
                  <Area key={p.id} type="monotone" dataKey={p.name} stroke={getPlayerColor(p)} fill={getPlayerColor(p) + '22'} strokeWidth={1.5} dot={false} />
                ))}
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <button onClick={onRestart} className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-colors">
          PLAY AGAIN
        </button>
      </div>
    </div>
  );
}

// ─── Main Game Screen ──────────────────────────────────────────────────────────
function GameScreen({ gameState, onConfirmAllocation, onForceNext }) {
  const human = gameState.players[0];
  // Pre-compute available tokens after Phase 1 (income) and Phase 2 (deductions)
  const projectedBalance = human.balance + BASE_INCOME - SURVIVAL_TAX - getMaintenanceCost(human.lifestyleLevel);
  const available = Math.max(0, projectedBalance);
  const round = gameState.round;
  const isTutorial = round <= 4;

  const [economy, setEconomy] = useState(0);
  const [military, setMilitary] = useState(0);
  const [lifestyleTokens, setLifestyleTokens] = useState(0);
  const [lifestyleAction, setLifestyleAction] = useState('maintain');
  const [attackTarget, setAttackTarget] = useState(null);

  const reserves = Math.max(0, available - economy - military - (lifestyleAction === 'upgrade' ? getUpgradeCost(human.lifestyleLevel + 1) : 0));

  const upgradeCost = getUpgradeCost(human.lifestyleLevel + 1);
  const canUpgrade = human.lifestyleLevel < 5 && available >= upgradeCost;
  const canDowngrade = human.lifestyleLevel > 0;

  const clampEcon = (val) => {
    const maxSpend = available - military - (lifestyleAction === 'upgrade' ? upgradeCost : 0);
    return Math.max(0, Math.min(maxSpend, val));
  };
  const clampMil = (val) => {
    const maxSpend = available - economy - (lifestyleAction === 'upgrade' ? upgradeCost : 0);
    return Math.max(0, Math.min(maxSpend, val));
  };

  const handleConfirm = () => {
    onConfirmAllocation({
      economy,
      military,
      lifestyle: lifestyleAction === 'upgrade' ? upgradeCost : 0,
      lifestyleAction,
      attackTarget,
    });
  };

  const opponents = gameState.players.filter(p => !p.isHuman);
  const lastRound = gameState.history[gameState.history.length - 1];

  return (
    <div className="min-h-screen bg-slate-900 text-white p-3">
      {/* Top Bar */}
      <div className="flex items-center justify-between mb-3 bg-slate-800 border border-slate-700 rounded-lg px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="text-slate-400 text-sm">Round</span>
          <span className="text-white font-bold text-lg">{round} / {TOTAL_ROUNDS}</span>
          {isTutorial && <span className="text-xs px-2 py-0.5 bg-blue-900 text-blue-300 rounded border border-blue-700">TUTORIAL</span>}
        </div>
        <div className="flex items-center gap-3">
          <SentimentBadge sentiment={gameState.sentiment} />
          <span className="text-slate-500 text-xs">×{gameState.multiplier.toFixed(2)}</span>
          {gameState.instability > 0 && (
            <span className="text-xs text-yellow-400">⚡ Instability: {gameState.instability.toFixed(1)}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <PlayerFlag player={human} />
          <span className="text-sm font-medium">{human.nationName}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Left: Player Status */}
        <div className="space-y-3">
          {/* Human status */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <div className="flex justify-between items-start mb-3">
              <div>
                <p className="text-slate-400 text-xs uppercase tracking-wider">Balance</p>
                <p className="text-3xl font-bold text-blue-400">{available.toFixed(1)}</p>
                <p className="text-slate-500 text-xs">tokens available</p>
              </div>
              <div className="text-right">
                <p className="text-slate-400 text-xs uppercase tracking-wider">VP</p>
                <p className="text-2xl font-bold text-yellow-400">{human.totalVP}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-slate-700 rounded p-2">
                <p className="text-slate-400">Lifestyle</p>
                <p className="text-white font-bold">Level {human.lifestyleLevel}</p>
                <p className="text-yellow-400">+{getVpPerRound(human.lifestyleLevel)} VP/round</p>
              </div>
              <div className="bg-slate-700 rounded p-2">
                <p className="text-slate-400">Military</p>
                <p className="text-white font-bold">{human.military.toFixed(1)}</p>
                <MilBar value={human.military} />
              </div>
            </div>
            {human.restructuringRoundsLeft > 0 && (
              <div className="mt-2 text-xs text-red-400 bg-red-900/20 rounded p-2 border border-red-800">
                ⚠ Restructuring ({human.restructuringRoundsLeft} rounds left) — 75% economy returns
              </div>
            )}
          </div>

          {/* Opponents summary */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <p className="text-slate-400 text-xs uppercase tracking-wider mb-3">Opponents</p>
            <div className="space-y-2">
              {opponents.map(p => (
                <div key={p.id} className="flex items-center gap-2 text-xs">
                  <PlayerFlag player={p} size="sm" />
                  <span className="flex-1 font-medium" style={{ color: getPlayerColor(p) }}>{p.name}</span>
                  <span className="text-slate-400">{p.balance.toFixed(1)}t</span>
                  <span className="text-orange-400">{p.military.toFixed(1)}⚔</span>
                  <span className="text-yellow-400">{p.totalVP}VP</span>
                  {p.restructuringRoundsLeft > 0 && <span className="text-red-400">🏚</span>}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Center: Allocation */}
        <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
          <div className="flex justify-between items-center mb-4">
            <p className="text-slate-300 text-sm font-semibold uppercase tracking-wider">Allocation</p>
            </div>

          {available <= 0 ? (
            <div className="text-center py-8 text-slate-500">
              <p>No tokens to allocate this round.</p>
              <button onClick={handleConfirm} className="mt-4 px-6 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg">
                Skip Round
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Economy */}
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-blue-400 font-medium">Economy (Common Pool)</span>
                  <span className="text-white font-bold">{economy}</span>
                </div>
                <input
                  type="range" min={0} max={available} step={1} value={economy}
                  onChange={e => setEconomy(clampEcon(parseInt(e.target.value)))}
                  className="w-full accent-blue-500"
                />
                <div className="flex justify-between text-xs text-slate-500 mt-0.5">
                  <span>0</span><span>{Math.floor(available)}</span>
                </div>
              </div>

              {/* Military */}
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-orange-400 font-medium">Military</span>
                  <span className="text-white font-bold">{military}</span>
                </div>
                <input
                  type="range" min={0} max={available} step={1} value={military}
                  onChange={e => setMilitary(clampMil(parseInt(e.target.value)))}
                  className="w-full accent-orange-500"
                />
              </div>

              {/* Reserves (auto) */}
              <div className="bg-slate-700/50 rounded p-2">
                <div className="flex justify-between text-xs">
                  <span className="text-green-400">Reserves (auto)</span>
                  <span className="text-white font-bold">{reserves.toFixed(1)}</span>
                </div>
              </div>

              {/* Lifestyle */}
              <div className="border border-slate-600 rounded-lg p-3">
                <p className="text-xs text-yellow-400 font-medium mb-2">Lifestyle (Level {human.lifestyleLevel} → {lifestyleAction === 'upgrade' ? human.lifestyleLevel + 1 : lifestyleAction === 'downgrade' ? Math.max(0, human.lifestyleLevel - 1) : human.lifestyleLevel})</p>
                <div className="flex gap-2">
                  {canUpgrade && (
                    <button
                      onClick={() => setLifestyleAction(lifestyleAction === 'upgrade' ? 'maintain' : 'upgrade')}
                      className={`flex-1 py-1 text-xs rounded border transition-colors ${lifestyleAction === 'upgrade' ? 'bg-yellow-600 border-yellow-500 text-white' : 'bg-slate-700 border-slate-600 text-slate-300 hover:border-yellow-600'}`}
                    >
                      ↑ Upgrade ({upgradeCost}t)
                    </button>
                  )}
                  <button
                    onClick={() => setLifestyleAction('maintain')}
                    className={`flex-1 py-1 text-xs rounded border transition-colors ${lifestyleAction === 'maintain' ? 'bg-slate-600 border-slate-500 text-white' : 'bg-slate-700 border-slate-600 text-slate-300'}`}
                  >
                    = Maintain
                  </button>
                  {canDowngrade && (
                    <button
                      onClick={() => setLifestyleAction(lifestyleAction === 'downgrade' ? 'maintain' : 'downgrade')}
                      className={`flex-1 py-1 text-xs rounded border transition-colors ${lifestyleAction === 'downgrade' ? 'bg-red-700 border-red-600 text-white' : 'bg-slate-700 border-slate-600 text-slate-300 hover:border-red-600'}`}
                    >
                      ↓ Downgrade (+{getDowngradeRefund(human.lifestyleLevel, human.lifestyleLevel - 1)}t)
                    </button>
                  )}
                </div>
              </div>

              {/* Attack Target */}
              <div>
                <p className="text-xs text-red-400 font-medium mb-1">Attack Target</p>
                <select
                  value={attackTarget ?? ''}
                  onChange={e => setAttackTarget(e.target.value === '' ? null : parseInt(e.target.value))}
                  className="w-full bg-slate-700 border border-slate-600 text-white rounded px-2 py-1.5 text-xs"
                >
                  <option value="">None</option>
                  {opponents.map(p => (
                    <option key={p.id} value={p.id}>{p.name} (mil: {p.military.toFixed(1)})</option>
                  ))}
                </select>
                {human.military < 1 && <p className="text-xs text-slate-500 mt-1">Build military strength to attack</p>}
              </div>

              <button
                onClick={handleConfirm}
                className="w-full bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-bold py-3 rounded-xl transition-colors text-sm"
              >
                CONFIRM ALLOCATION
              </button>
            </div>
          )}
        </div>

        {/* Right: History & Events */}
        <div className="space-y-3">
          {/* Event Log */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <p className="text-slate-400 text-xs uppercase tracking-wider mb-2">Events</p>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {gameState.eventLog.slice(-8).reverse().map((evt, i) => (
                <div key={i} className={`text-xs px-2 py-1 rounded ${evt.includes('CRASH') || evt.includes('CRISIS') ? 'bg-red-900/30 text-red-300 border border-red-800' : evt.includes('BANKRUPT') ? 'bg-orange-900/30 text-orange-300' : evt.includes('attacked') ? 'bg-yellow-900/20 text-yellow-300' : 'text-slate-400 bg-slate-700/30'}`}>
                  {evt}
                </div>
              ))}
              {gameState.eventLog.length === 0 && <p className="text-slate-600 text-xs">No events yet.</p>}
            </div>
          </div>

          {/* VP Scoreboard */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <p className="text-slate-400 text-xs uppercase tracking-wider mb-2">VP Scoreboard</p>
            <div className="space-y-1">
              {[...gameState.players].sort((a, b) => b.totalVP - a.totalVP).map((p, i) => (
                <div key={p.id} className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 w-4">{i + 1}.</span>
                  <PlayerFlag player={p} size="sm" />
                  <span className="flex-1" style={{ color: getPlayerColor(p) }}>{p.isHuman ? p.nationName : p.name}</span>
                  <span className="text-yellow-400 font-bold">{p.totalVP} VP</span>
                </div>
              ))}
            </div>
          </div>

          {/* History Table */}
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <p className="text-slate-400 text-xs uppercase tracking-wider mb-2">History (last {Math.min(5, gameState.history.length)} rounds)</p>
            <div className="overflow-x-auto max-h-48 overflow-y-auto">
              {gameState.history.length === 0 ? (
                <p className="text-slate-600 text-xs">No rounds played yet.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-700">
                      <th className="text-left pb-1">R</th>
                      <th className="text-left pb-1">Nation</th>
                      <th className="text-right pb-1">Eco</th>
                      <th className="text-right pb-1">Mil</th>
                      <th className="text-right pb-1">Bal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...gameState.history].reverse().slice(0, 5).flatMap(r =>
                      r.allocations.map(alloc => {
                        const player = gameState.players.find(p => p.id === alloc.playerId);
                        const snap = r.playerSnapshots.find(s => s.id === alloc.playerId);
                        if (!player) return null;
                        return (
                          <tr key={`${r.round}-${alloc.playerId}`} className="border-b border-slate-700/30">
                            <td className="py-0.5 text-slate-500">{r.round}</td>
                            <td className="py-0.5">
                              <span style={{ color: getPlayerColor(player) }}>{player.isHuman ? player.nationName : player.name}</span>
                            </td>
                            <td className="py-0.5 text-right text-blue-400">{alloc.economy}</td>
                            <td className="py-0.5 text-right text-orange-400">{alloc.military}</td>
                            <td className="py-0.5 text-right text-slate-300">{snap?.balance?.toFixed(1) ?? '?'}</td>
                          </tr>
                        );
                      }).filter(Boolean)
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
      <DebugPanel gameState={gameState} />
    </div>
  );
}

// ─── Debug Panel ──────────────────────────────────────────────────────────────
function DebugPanel({ gameState }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [viewRound, setViewRound] = useState(null);

  const logs = gameState?.debugLogs ?? [];
  const latestRound = logs[logs.length - 1]?.round ?? null;
  const displayRound = viewRound ?? latestRound;
  const roundLog = logs.find(l => l.round === displayRound);

  const copyAll = () => {
    const text = JSON.stringify(logs, null, 2);
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const copyRound = () => {
    const text = JSON.stringify(roundLog, null, 2);
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <>
      {/* Floating toggle button */}
      <button
        onClick={() => setOpen(o => !o)}
        className="fixed bottom-4 right-4 z-50 bg-slate-700 hover:bg-slate-600 border border-slate-500 text-slate-300 text-xs font-mono px-3 py-1.5 rounded-lg shadow-lg"
      >
        {open ? '✕ Debug' : '🐛 Debug'}
      </button>

      {open && (
        <div className="fixed bottom-14 right-4 z-50 w-[480px] max-w-[95vw] max-h-[70vh] bg-slate-900 border border-slate-600 rounded-xl shadow-2xl flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-700 flex-shrink-0">
            <span className="text-slate-300 text-xs font-semibold font-mono">Debug Logs — {logs.length} round{logs.length !== 1 ? 's' : ''}</span>
            <div className="flex gap-2">
              <button onClick={copyRound} className="text-xs px-2 py-1 bg-blue-700 hover:bg-blue-600 text-white rounded font-mono">
                {copied ? '✓ Copied' : 'Copy Round'}
              </button>
              <button onClick={copyAll} className="text-xs px-2 py-1 bg-slate-600 hover:bg-slate-500 text-white rounded font-mono">
                Copy All
              </button>
            </div>
          </div>

          {/* Round selector */}
          {logs.length > 0 && (
            <div className="flex gap-1 px-3 py-2 border-b border-slate-700 flex-wrap flex-shrink-0">
              {logs.map(l => (
                <button
                  key={l.round}
                  onClick={() => setViewRound(l.round)}
                  className={`text-xs px-2 py-0.5 rounded font-mono transition-colors ${displayRound === l.round ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'}`}
                >
                  R{l.round}
                </button>
              ))}
            </div>
          )}

          {/* Log content */}
          <div className="overflow-y-auto flex-1 p-3">
            {roundLog ? (
              <div className="space-y-3 text-xs font-mono">
                {/* Economy phase */}
                <div>
                  <p className="text-yellow-400 font-bold mb-1">── Economy (Phase 4)</p>
                  <div className="bg-slate-800 rounded p-2 space-y-0.5 text-slate-300">
                    <p>Pool total: <span className="text-blue-300">{roundLog.phases.economy?.poolTotal}</span> | Return: <span className="text-blue-300">{roundLog.phases.economy?.poolReturn}</span> | Per player: <span className="text-blue-300">{roundLog.phases.economy?.perPlayerReturn}</span></p>
                    <p>Multiplier: <span className="text-slate-400">{roundLog.phases.economy?.multiplierBefore}</span> → <span className="text-green-300">{roundLog.phases.economy?.multiplierAfter}</span></p>
                    <p>Instability: <span className="text-slate-400">{roundLog.phases.economy?.instabilityBefore}</span> → <span className={roundLog.phases.economy?.crashed ? 'text-red-400 font-bold' : 'text-orange-300'}>{roundLog.phases.economy?.instabilityAfter}</span> / {roundLog.phases.economy?.crashThreshold}</p>
                    <p>Sentiment: <span className="text-purple-300">{roundLog.phases.economy?.sentiment}</span> | Optimal band: {roundLog.phases.economy?.optimalBand} | Crashed: <span className={roundLog.phases.economy?.crashed ? 'text-red-400 font-bold' : 'text-slate-500'}>{String(roundLog.phases.economy?.crashed)}</span></p>
                  </div>
                </div>

                {/* Allocations */}
                <div>
                  <p className="text-yellow-400 font-bold mb-1">── Allocations (Phase 3)</p>
                  <div className="space-y-1">
                    {roundLog.phases.allocations?.map(a => (
                      <div key={a.id} className="bg-slate-800 rounded p-2">
                        <p className={a.isHuman ? 'text-blue-300 font-bold' : 'text-slate-300'}>
                          {a.name}{a.isHuman ? ' [YOU]' : ''}
                        </p>
                        <p className="text-slate-400">
                          econ: <span className="text-blue-300">{a.economy}</span> ({(a.economyPct * 100).toFixed(0)}%) | mil: <span className="text-orange-300">{a.military}</span> | lifestyle: {a.lifestyleAction} | reserves: <span className="text-green-300">{a.reserves}</span>
                          {a.attackTarget !== null && a.attackTarget !== undefined && <span className="text-red-400"> | ⚔→{a.attackTarget}</span>}
                        </p>
                        {a.reactiveState && (
                          <p className="text-slate-500 mt-0.5">
                            threat:{a.reactiveState.threatLevel} bust:{a.reactiveState.roundsInBust} overheat:{a.reactiveState.roundsInOverheat} bankrupt:{String(a.reactiveState.hasBankrupted)}
                            {Object.keys(a.reactiveState.grievance).length > 0 && ` grievance:${JSON.stringify(a.reactiveState.grievance)}`}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Military */}
                {roundLog.phases.military?.attacks?.length > 0 && (
                  <div>
                    <p className="text-yellow-400 font-bold mb-1">── Military (Phase 5)</p>
                    <div className="bg-slate-800 rounded p-2 space-y-1 text-slate-300">
                      {roundLog.phases.military.attacks.map((a, i) => (
                        <p key={i}>
                          <span className="text-red-300">{a.attacker}</span> → <span className="text-slate-300">{a.defender}</span> | ratio: {a.ratio} | attrit: -{a.attackerAttrition}/{a.defenderAttrition} | plunder: <span className="text-yellow-300">{a.plunder}</span>
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {/* Bankruptcy */}
                {roundLog.phases.bankruptcy !== 'none' && (
                  <div>
                    <p className="text-red-400 font-bold mb-1">── Bankruptcy (Phase 6)</p>
                    <div className="bg-red-900/20 border border-red-800 rounded p-2 text-slate-300">
                      {roundLog.phases.bankruptcy.map((b, i) => (
                        <p key={i}>{b.name} bankrupt at {b.balanceBefore} → bailout {b.bailout}</p>
                      ))}
                    </div>
                  </div>
                )}

                {/* End state */}
                <div>
                  <p className="text-yellow-400 font-bold mb-1">── End State</p>
                  <div className="bg-slate-800 rounded p-2 space-y-0.5">
                    {roundLog.endState?.map(p => (
                      <p key={p.id} className="text-slate-300">
                        <span className={p.name === 'Player' || p.id === 0 ? 'text-blue-300' : 'text-slate-300'}>{p.name}</span>: bal <span className="text-green-300">{p.balance}</span> | mil <span className="text-orange-300">{p.military}</span> | ls {p.lifestyleLevel} | vp <span className="text-yellow-300">{p.totalVP}</span>{p.restructuringRoundsLeft > 0 ? <span className="text-red-400"> [restructure:{p.restructuringRoundsLeft}]</span> : ''}
                      </p>
                    ))}
                  </div>
                </div>

                {/* Events */}
                {roundLog.events?.length > 0 && (
                  <div>
                    <p className="text-yellow-400 font-bold mb-1">── Events</p>
                    <div className="bg-slate-800 rounded p-2 space-y-0.5">
                      {roundLog.events.map((e, i) => <p key={i} className="text-slate-300">{e}</p>)}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-slate-600 text-xs font-mono text-center mt-8">No rounds played yet.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function ResolutionScreen({ gameState, roundResult, onNext }) {
  const lastRound = gameState.history[gameState.history.length - 1];
  const log = gameState.debugLogs?.[gameState.debugLogs.length - 1];
  const econ = log?.phases?.economy;

  // Compute per-player net economy flow: contributed X, received Y
  const perPlayerReturn = econ ? parseFloat(econ.perPlayerReturn) : 0;
  const poolTotal = econ ? econ.poolTotal : 0;
  const multiplierAfter = parseFloat(econ?.multiplierAfter ?? gameState.multiplier);
  const multiplierBefore = parseFloat(econ?.multiplierBefore ?? gameState.multiplier);
  const optimalLow = OPTIMAL_INVESTMENT_LOW;
  const optimalHigh = OPTIMAL_INVESTMENT_HIGH;
  const maxPool = optimalHigh * 1.6; // for bar scaling

  const sentimentColor = SENTIMENT_COLORS[gameState.sentiment] || '#9CA3AF';

  return (
    <div className="min-h-screen bg-slate-900 text-white p-4">
      <div className="max-w-3xl mx-auto">

        {/* Header */}
        <div className={`text-center mb-5 ${lastRound?.crashed ? 'animate-pulse' : ''}`}>
          <h2 className="text-2xl font-bold mb-1">
            {lastRound?.crashed ? '💥 ECONOMIC CRASH!' : `Round ${gameState.round} Complete`}
          </h2>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <SentimentBadge sentiment={gameState.sentiment} />
            <span className="text-slate-400 text-sm">
              Multiplier {multiplierBefore.toFixed(2)} → <span style={{ color: multiplierAfter >= multiplierBefore ? '#22c55e' : '#ef4444' }}>{multiplierAfter.toFixed(2)}</span>
            </span>
            {gameState.instability > 0 && (
              <span className="text-yellow-400 text-sm">⚡ Instability: {gameState.instability.toFixed(1)}/{gameState.crashThreshold}</span>
            )}
          </div>
        </div>

        {/* Events */}
        {roundResult?.events?.filter(e => e).length > 0 && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-3 mb-4 space-y-1">
            {roundResult.events.map((evt, i) => (
              <div key={i} className={`text-sm px-3 py-1.5 rounded ${evt.includes('CRASH') || evt.includes('CRISIS') ? 'bg-red-900/40 text-red-300 border border-red-700 font-bold' : evt.includes('BANKRUPT') ? 'bg-orange-900/30 text-orange-300' : evt.includes('attacked') ? 'bg-yellow-900/20 text-yellow-300' : evt.includes('upgraded') ? 'bg-green-900/20 text-green-300' : 'text-slate-400'}`}>
                {evt}
              </div>
            ))}
          </div>
        )}

        {/* ── Economy Pool Explainer ── */}
        {econ && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4 mb-4">
            <p className="text-slate-400 text-xs uppercase tracking-widest mb-3">How the Shared Economy Worked This Round</p>

            {/* Pool bar */}
            <div className="mb-4">
              <div className="flex justify-between text-xs text-slate-400 mb-1">
                <span>Total contributed to pool</span>
                <span className="font-bold text-white">{poolTotal} tokens</span>
              </div>
              <div className="relative h-5 bg-slate-700 rounded-full overflow-hidden">
                {/* optimal band shading */}
                <div
                  className="absolute h-full bg-green-900/40 border-x border-green-700/50"
                  style={{
                    left: `${(optimalLow / maxPool) * 100}%`,
                    width: `${((optimalHigh - optimalLow) / maxPool) * 100}%`,
                  }}
                />
                {/* actual pool bar */}
                <div
                  className="absolute h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, (poolTotal / maxPool) * 100)}%`,
                    backgroundColor: poolTotal < optimalLow ? '#ef4444' : poolTotal <= optimalHigh ? '#22c55e' : '#f97316',
                    opacity: 0.85,
                  }}
                />
              </div>
              <div className="flex justify-between text-xs text-slate-500 mt-1">
                <span>0</span>
                <span className="text-green-600">Optimal: {optimalLow}–{optimalHigh}</span>
                <span>{Math.round(maxPool)}</span>
              </div>
            </div>

            {/* Math breakdown */}
            <div className="grid grid-cols-3 gap-2 text-center mb-3">
              <div className="bg-slate-700/60 rounded-lg p-2">
                <p className="text-slate-500 text-xs mb-0.5">Pool Total</p>
                <p className="text-blue-300 font-bold text-lg">{poolTotal}</p>
                <p className="text-slate-500 text-xs">tokens invested</p>
              </div>
              <div className="bg-slate-700/60 rounded-lg p-2">
                <p className="text-slate-500 text-xs mb-0.5">× Multiplier</p>
                <p className="text-purple-300 font-bold text-lg">{multiplierBefore.toFixed(2)}</p>
                <p className="text-slate-500 text-xs">= {econ.poolReturn} returned</p>
              </div>
              <div className="bg-slate-700/60 rounded-lg p-2">
                <p className="text-slate-500 text-xs mb-0.5">÷ 5 Nations</p>
                <p className="text-green-300 font-bold text-lg">+{perPlayerReturn.toFixed(1)}</p>
                <p className="text-slate-500 text-xs">each received</p>
              </div>
            </div>

            <p className="text-xs text-slate-500 text-center">
              {poolTotal < optimalLow
                ? `Under-invested — pool below optimal band (${optimalLow}–${optimalHigh}). Multiplier falls.`
                : poolTotal <= optimalHigh
                ? `Well invested — pool within optimal band. Multiplier grows.`
                : `Over-invested — excess causes instability. Multiplier rises but crash risk increases.`}
            </p>
          </div>
        )}

        {/* ── Nation Breakdown ── */}
        {lastRound && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-4 mb-4">
            <p className="text-slate-400 text-xs uppercase tracking-widest mb-1">What Each Nation Did</p>
            <div className="text-xs text-slate-600 mb-3 flex gap-4">
              <span><span className="text-blue-400">■</span> Economy</span>
              <span><span className="text-orange-400">■</span> Military</span>
              <span><span className="text-green-400">■</span> Reserves (kept)</span>
            </div>

            <div className="space-y-3">
              {lastRound.allocations.map(alloc => {
                const player = gameState.players.find(p => p.id === alloc.playerId);
                const snap = lastRound.playerSnapshots.find(s => s.id === alloc.playerId);
                if (!player) return null;
                const color = getPlayerColor(player);
                const total = alloc.economy + alloc.military + (alloc.reserves ?? 0) + (alloc.lifestyle ?? 0) || 1;
                const econPct = (alloc.economy / total) * 100;
                const milPct = (alloc.military / total) * 100;
                const lifePct = ((alloc.lifestyle ?? 0) / total) * 100;
                const resPct = Math.max(0, 100 - econPct - milPct - lifePct);
                const inRestructuring = econ?.returns?.find(r => r.id === player.id)?.inRestructuring;
                const received = inRestructuring ? perPlayerReturn * BANKRUPTCY_EFFICIENCY_PENALTY : perPlayerReturn;

                return (
                  <div key={alloc.playerId} className={`rounded-lg p-3 border ${player.isHuman ? 'border-blue-700/50 bg-blue-900/10' : 'border-slate-700/40 bg-slate-700/20'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
                        <span className="font-bold text-sm" style={{ color }}>
                          {player.isHuman ? player.nationName : player.name}
                          {player.isHuman && <span className="text-blue-400 text-xs ml-1">(you)</span>}
                        </span>
                        {alloc.attackTarget !== null && alloc.attackTarget !== undefined && (
                          <span className="text-red-400 text-xs">⚔ attacked {gameState.players.find(p => p.id === alloc.attackTarget)?.name}</span>
                        )}
                        {inRestructuring && <span className="text-red-400 text-xs">🏚 restructuring</span>}
                      </div>
                      <div className="text-right">
                        <span className="text-yellow-400 font-bold">{snap?.totalVP ?? '?'} VP</span>
                        <span className="text-slate-500 text-xs ml-2">bal: <span className="text-white">{snap?.balance?.toFixed(1) ?? '?'}</span></span>
                      </div>
                    </div>

                    {/* Allocation bar */}
                    <div className="h-4 rounded-full overflow-hidden flex mb-2 bg-slate-900">
                      {econPct > 0 && <div className="h-full bg-blue-500" style={{ width: `${econPct}%` }} title={`Economy: ${alloc.economy}`} />}
                      {milPct > 0 && <div className="h-full bg-orange-500" style={{ width: `${milPct}%` }} title={`Military: ${alloc.military}`} />}
                      {lifePct > 0 && <div className="h-full bg-yellow-500" style={{ width: `${lifePct}%` }} title={`Lifestyle: ${alloc.lifestyle}`} />}
                      {resPct > 0 && <div className="h-full bg-green-700" style={{ width: `${resPct}%` }} title="Reserves" />}
                    </div>

                    {/* Token detail row */}
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                      <span className="text-blue-400">
                        Economy: <strong>{alloc.economy}</strong>
                        <span className="text-slate-500"> invested → </span>
                        <span className="text-green-400">+{received.toFixed(1)} received</span>
                        {inRestructuring && <span className="text-red-400"> (75% penalty)</span>}
                      </span>
                      {alloc.military > 0 && <span className="text-orange-400">Military: <strong>+{alloc.military}</strong></span>}
                      <span className="text-yellow-400 capitalize">Lifestyle: {alloc.lifestyleAction} Lv{snap?.lifestyleLevel ?? '?'}</span>
                      {(alloc.reserves ?? 0) > 0 && <span className="text-green-400">Reserves: <strong>{(alloc.reserves ?? 0).toFixed(1)}</strong> kept</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <button onClick={onNext} className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-colors">
          {gameState.round >= TOTAL_ROUNDS ? 'VIEW FINAL RESULTS' : 'NEXT ROUND →'}
        </button>
      </div>
      <DebugPanel gameState={gameState} />
    </div>
  );
}

// ─── Root Component ───────────────────────────────────────────────────────────
export default function NationsOfFortune() {
  const [screen, setScreen] = useState('pregame'); // pregame, survey, game, resolution, gameover
  const [gameState, setGameState] = useState(null);
  const [pendingAllocation, setPendingAllocation] = useState(null);
  const [roundEvents, setRoundEvents] = useState([]);
  const [pendingPlayer, setPendingPlayer] = useState(null); // { playerName, nationName }

  const handleProceedToSurvey = useCallback((playerName, nationName) => {
    setPendingPlayer({ playerName, nationName });
    setScreen('survey');
  }, []);

  const startGame = useCallback((surveyAnswers) => {
    const { playerName, nationName } = pendingPlayer;
    const initialState = createInitialState(playerName, nationName);
    initialState.round = 1;
    initialState.surveyAnswers = surveyAnswers;
    setGameState(initialState);
    setScreen('game');
  }, [pendingPlayer]);

  const handleConfirmAllocation = useCallback((allocation) => {
    if (!gameState) return;

    const eventsThisRound = [];
    const newState = processRound(gameState, allocation);

    // Collect events from the last history entry
    const lastHist = newState.history[newState.history.length - 1];

    setGameState(newState);
    setRoundEvents(eventsThisRound);
    setScreen('resolution');
  }, [gameState]);

  const handleNext = useCallback(() => {
    if (!gameState) return;
    if (gameState.round >= TOTAL_ROUNDS) {
      setScreen('gameover');
      return;
    }
    // Advance to next round
    setGameState(prev => {
      const gs = deepClone(prev);
      gs.round = gs.round + 1;
      return gs;
    });
    setScreen('game');
  }, [gameState]);

  const handleRestart = useCallback(() => {
    setGameState(null);
    setPendingPlayer(null);
    setScreen('pregame');
  }, []);

  if (screen === 'pregame') return <PreGameScreen onProceedToSurvey={handleProceedToSurvey} />;
  if (screen === 'survey') return (
    <SurveyScreen
      playerName={pendingPlayer?.playerName}
      nationName={pendingPlayer?.nationName}
      onComplete={startGame}
    />
  );
  if (!gameState) return <PreGameScreen onProceedToSurvey={handleProceedToSurvey} />;
  if (screen === 'gameover') return <EndGameScreen gameState={gameState} onRestart={handleRestart} />;
  if (screen === 'resolution') {
    return <ResolutionScreen gameState={gameState} roundResult={{ events: gameState.eventLog.slice(-10) }} onNext={handleNext} />;
  }

  return (
    <GameScreen
      key={gameState.round}
      gameState={gameState}
      onConfirmAllocation={handleConfirmAllocation}
      onForceNext={handleNext}
    />
  );
}
