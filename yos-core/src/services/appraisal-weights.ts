import prisma from '../prisma';

export const APPRAISAL_COMPONENTS = ['productivity', 'schedule', 'quality', 'hse', 'equipmentCare', 'attendance'] as const;
export type AppraisalComponent = (typeof APPRAISAL_COMPONENTS)[number];
export type AppraisalWeights = Record<AppraisalComponent, number>;

export const DEFAULT_APPRAISAL_WEIGHTS: AppraisalWeights = {
  productivity: 35,
  schedule: 20,
  quality: 15,
  hse: 15,
  equipmentCare: 10,
  attendance: 5,
};

const CONFIG_KEY = 'incentive.appraisal_weights';

/** Parse and validate a full weight set; every component must be present and the total must be 100. */
export function parseAppraisalWeights(input: unknown): AppraisalWeights {
  if (!input || typeof input !== 'object') throw new Error('Provide a weight for every appraisal component.');
  const raw = input as Record<string, unknown>;
  const weights = {} as AppraisalWeights;
  for (const component of APPRAISAL_COMPONENTS) {
    const value = Number(raw[component]);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(`Enter a weight between 0 and 100 for ${component}.`);
    }
    weights[component] = value;
  }
  const total = APPRAISAL_COMPONENTS.reduce((sum, key) => sum + weights[key], 0);
  if (Math.abs(total - 100) > 0.01) throw new Error(`Appraisal weights must add up to 100 (currently ${total}).`);
  return weights;
}

export async function getAppraisalWeights(): Promise<AppraisalWeights> {
  const stored = await prisma.systemConfig.findUnique({ where: { key: CONFIG_KEY } });
  if (!stored) return { ...DEFAULT_APPRAISAL_WEIGHTS };
  try {
    return parseAppraisalWeights(JSON.parse(stored.value));
  } catch {
    return { ...DEFAULT_APPRAISAL_WEIGHTS };
  }
}

export async function saveAppraisalWeights(input: unknown, description?: string): Promise<AppraisalWeights> {
  const weights = parseAppraisalWeights(input);
  await prisma.systemConfig.upsert({
    where: { key: CONFIG_KEY },
    create: { key: CONFIG_KEY, value: JSON.stringify(weights), group: 'INCENTIVES', description: description ?? 'Weighted appraisal components (total 100)' },
    update: { value: JSON.stringify(weights) },
  });
  return weights;
}
