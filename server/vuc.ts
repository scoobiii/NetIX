import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { VucCertificate, VucVerificationResult } from '../src/types/ups.ts';

const SHA256_RE = /^[a-f0-9]{64}$/i;

const keyPair = crypto.generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

let latestCertificate: VucCertificate | null = null;

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function getPublicKeyPem(): string {
  return keyPair.publicKey;
}

export function getLatestCertificate(): VucCertificate | null {
  return latestCertificate;
}

function resolveGitCommit(): string {
  const envCommit = process.env.GIT_COMMIT || process.env.COMMIT_SHA || process.env.GITHUB_SHA;
  if (envCommit && /^[a-f0-9]{7,40}$/i.test(envCommit.trim())) {
    return envCommit.trim().slice(0, 12);
  }
  return 'workspace-runtime';
}

export function createVucCertificate(params: {
  domain: string;
  inputPayload: string | Buffer;
  outputPayload: string | Buffer;
  durationMs: number;
  status: 'VALID' | 'ERROR';
  runner?: string;
}): VucCertificate {
  const timestamp = new Date().toISOString();
  const commit = resolveGitCommit();
  const nodeVersion = process.version;
  const hashInput = sha256Hex(params.inputPayload);
  const hashOutput = sha256Hex(params.outputPayload);
  const processMaterial = `${params.domain}|${nodeVersion}|${commit}|${timestamp}`;
  const hashProcesso = sha256Hex(processMaterial);

  const signingPayload = `${hashInput}:${hashOutput}:${hashProcesso}`;
  const signatureBuffer = crypto.sign(null, Buffer.from(signingPayload, 'utf8'), keyPair.privateKey);
  const signatureBase64 = signatureBuffer.toString('base64');

  const vucId = `vuc-${sha256Hex(`${signingPayload}:${timestamp}`).slice(0, 12)}`;

  const certificate: VucCertificate = {
    vuc_id: vucId,
    hash_input: hashInput,
    hash_output: hashOutput,
    hash_processo: hashProcesso,
    assinatura_ed25519: signatureBase64,
    public_key_pem: keyPair.publicKey,
    commit,
    runner: params.runner ?? 'liebert-vision-server',
    duracao_ms: Math.max(0, Math.round(params.durationMs)),
    status: params.status,
    timestamp,
    domain: params.domain,
    node_version: nodeVersion,
  };

  latestCertificate = certificate;

  // Attempt best-effort persistence to proof/vuc-latest.json without failing read-only containers
  try {
    const proofDir = path.resolve(process.cwd(), 'proof');
    fs.mkdirSync(proofDir, { recursive: true });
    fs.writeFileSync(path.join(proofDir, 'vuc-latest.json'), JSON.stringify(certificate, null, 2), 'utf8');
  } catch {
    // Ignore filesystem errors in restricted environments
  }

  return certificate;
}

export function verifyVucCertificate(cert: Partial<VucCertificate>): VucVerificationResult {
  const checkedAt = new Date().toISOString();
  const vucId = typeof cert.vuc_id === 'string' && cert.vuc_id.length > 0 ? cert.vuc_id : 'desconhecido';

  if (
    typeof cert.hash_input !== 'string' ||
    typeof cert.hash_output !== 'string' ||
    typeof cert.hash_processo !== 'string' ||
    typeof cert.assinatura_ed25519 !== 'string' ||
    typeof cert.public_key_pem !== 'string'
  ) {
    return {
      valid: false,
      signature_valid: false,
      hashes_well_formed: false,
      checked_at: checkedAt,
      vuc_id: vucId,
      message: 'Campos obrigatórios do certificado VUC ausentes ou inválidos.',
      algorithm: 'SHA-256 + Ed25519',
    };
  }

  const hashesWellFormed =
    SHA256_RE.test(cert.hash_input) &&
    SHA256_RE.test(cert.hash_output) &&
    SHA256_RE.test(cert.hash_processo);

  if (!hashesWellFormed) {
    return {
      valid: false,
      signature_valid: false,
      hashes_well_formed: false,
      checked_at: checkedAt,
      vuc_id: vucId,
      message: 'Um ou mais hashes SHA-256 não possuem 64 caracteres hexadecimais válidos.',
      algorithm: 'SHA-256 + Ed25519',
    };
  }

  try {
    const publicKeyObj = crypto.createPublicKey(cert.public_key_pem);
    if (publicKeyObj.asymmetricKeyType !== 'ed25519') {
      return {
        valid: false,
        signature_valid: false,
        hashes_well_formed: true,
        checked_at: checkedAt,
        vuc_id: vucId,
        message: 'A chave pública fornecida não é do tipo Ed25519.',
        algorithm: 'SHA-256 + Ed25519',
      };
    }

    const signingPayload = `${cert.hash_input}:${cert.hash_output}:${cert.hash_processo}`;
    const sigBuffer = Buffer.from(cert.assinatura_ed25519, 'base64');
    const signatureValid = crypto.verify(null, Buffer.from(signingPayload, 'utf8'), publicKeyObj, sigBuffer);

    return {
      valid: signatureValid && hashesWellFormed,
      signature_valid: signatureValid,
      hashes_well_formed: hashesWellFormed,
      checked_at: checkedAt,
      vuc_id: vucId,
      message: signatureValid
        ? 'Assinatura Ed25519 e hashes SHA-256 confirmados matematicamente.'
        : 'Falha criptográfica: assinatura Ed25519 não corresponde aos hashes informados (possível adulteração).',
      algorithm: 'SHA-256 + Ed25519',
    };
  } catch {
    return {
      valid: false,
      signature_valid: false,
      hashes_well_formed: hashesWellFormed,
      checked_at: checkedAt,
      vuc_id: vucId,
      message: 'Chave pública PEM ou assinatura Base64 malformada.',
      algorithm: 'SHA-256 + Ed25519',
    };
  }
}
