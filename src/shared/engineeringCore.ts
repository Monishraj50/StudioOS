/**
 * ENGINEERING_CORE_CATEGORIES — the 54 skills from alirezarezvani/claude-skills'
 * `engineering-team/` domain, merged straight into `resources/skills/` so
 * every agent gets them automatically (no install step — "keep engineering
 * core as default available in the platform"). Grouped here purely for
 * display (Add Agent modal) — the grouping has no effect on which skills an
 * agent actually gets; `ENGINEERING_CORE_SKILLS` (the flattened list) is
 * what the main process reads from disk.
 */
export interface EngineeringCoreCategory {
  label: string;
  skills: string[];
}

export const ENGINEERING_CORE_CATEGORIES: EngineeringCoreCategory[] = [
  {
    label: 'Senior roles',
    skills: [
      'senior-architect',
      'senior-backend',
      'senior-computer-vision',
      'senior-data-engineer',
      'senior-data-scientist',
      'senior-devops',
      'senior-frontend',
      'senior-fullstack',
      'senior-ml-engineer',
      'senior-prompt-engineer',
      'senior-qa',
      'senior-secops',
      'senior-security'
    ]
  },
  {
    label: 'Dev workflow',
    skills: [
      'code-reviewer',
      'engineering-skills',
      'epic-design',
      'extract',
      'fix',
      'generate',
      'incident-commander',
      'incident-response',
      'memory-review',
      'memory-status',
      'migrate',
      'promote',
      'remember',
      'report',
      'self-improving-agent',
      'tech-stack-evaluator'
    ]
  },
  {
    label: 'Testing & QA',
    skills: [
      'a11y-audit',
      'coverage',
      'pw',
      'pw-init',
      'pw-review',
      'red-green-proof',
      'tdd-guide',
      'testrail'
    ]
  },
  {
    label: 'Security',
    skills: [
      'adversarial-reviewer',
      'ai-security',
      'cloud-security',
      'named-persona-adversarial-review',
      'red-team',
      'security-pen-testing',
      'threat-detection'
    ]
  },
  {
    label: 'Cloud & infra',
    skills: [
      'aws-solution-architect',
      'azure-cloud-architect',
      'embedded-iot-mentor',
      'gcp-cloud-architect',
      'snowflake-development'
    ]
  },
  {
    label: 'Integrations',
    skills: [
      'browserstack',
      'email-template-builder',
      'google-workspace-cli',
      'ms365-tenant-manager',
      'stripe-integration-expert'
    ]
  }
];

export const ENGINEERING_CORE_SKILLS: string[] = ENGINEERING_CORE_CATEGORIES.flatMap((c) => c.skills);
