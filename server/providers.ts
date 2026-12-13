import { BedrockRuntimeClient, GetAsyncInvokeCommand, StartAsyncInvokeCommand } from '@aws-sdk/client-bedrock-runtime';
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import type { Scene } from '../shared/types.ts';

export type GithubIdentity = { id: string; name: string; login: string; avatar: string; email: string };
export type GithubSettings = { clientId: string; clientSecret: string };
export interface GithubProvider { settings(): Promise<GithubSettings | undefined>; exchange(code: string, verifier: string, redirectUri: string): Promise<GithubIdentity>; }
export class GithubOAuth implements GithubProvider {
  private cached?: { value: GithubSettings | undefined; until: number };
  async settings() {
    if (this.cached && this.cached.until > Date.now()) return this.cached.value;
    let clientId = process.env.GITHUB_CLIENT_ID || ''; let clientSecret = process.env.GITHUB_CLIENT_SECRET || '';
    if (process.env.GITHUB_SECRET_ARN) {
      const secret = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: process.env.GITHUB_SECRET_ARN }));
      const parsed = JSON.parse(secret.SecretString || '{}'); clientId = parsed.clientId || ''; clientSecret = parsed.clientSecret || '';
    }
    const value = clientId && clientSecret ? { clientId, clientSecret } : undefined;
    this.cached = { value, until: Date.now() + (value ? 300000 : 15000) }; return value;
  }
  async exchange(code: string, verifier: string, redirectUri: string) {
    const settings = await this.settings(); if (!settings) throw new Error('GitHub is not configured');
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: settings.clientId, client_secret: settings.clientSecret, code, code_verifier: verifier, redirect_uri: redirectUri }), signal: AbortSignal.timeout(15000) });
    if (!tokenResponse.ok) throw new Error('GitHub token exchange failed');
    const token = await tokenResponse.json() as { access_token?: string }; if (!token.access_token) throw new Error('GitHub token exchange failed');
    const headers = { Authorization: 'Bearer ' + token.access_token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'SkillSprint' };
    const [userResponse, emailResponse] = await Promise.all([fetch('https://api.github.com/user', { headers, signal: AbortSignal.timeout(15000) }), fetch('https://api.github.com/user/emails', { headers, signal: AbortSignal.timeout(15000) })]);
    if (!userResponse.ok || !emailResponse.ok) throw new Error('GitHub identity lookup failed');
    const user = await userResponse.json() as { id: number; login: string; name?: string; avatar_url?: string };
    const emails = await emailResponse.json() as { email: string; verified: boolean; primary: boolean }[];
    const email = emails.find(item => item.primary && item.verified) || emails.find(item => item.verified);
    if (!email) throw new Error('UNVERIFIED_EMAIL');
    if (!Number.isSafeInteger(user.id) || user.id <= 0 || !user.login) throw new Error('Invalid GitHub identity');
    // The provider token is used only for identity validation and is never saved or returned to the browser.
    return { id: String(user.id), name: (user.name || user.login).slice(0, 80), login: user.login, avatar: user.avatar_url || '', email: email.email };
  }
}
export interface VideoProvider {
  start(userId: string, id: string, prompt: string): Promise<string>;
  status(userId: string, id: string, arn: string): Promise<{ status: 'ready' | 'queued' | 'failed'; url?: string }>;
  deleteUser(userId: string): Promise<void>;
}
export class BedrockVideo implements VideoProvider {
  bedrock = new BedrockRuntimeClient({}); s3 = new S3Client({});
  constructor(private bucket: string, private model: string) {}
  async start(userId: string, id: string, prompt: string) {
    const result = await this.bedrock.send(new StartAsyncInvokeCommand({ modelId: this.model, clientRequestToken: id, modelInput: { taskType: 'TEXT_VIDEO', textToVideoParams: { text: prompt }, videoGenerationConfig: { durationSeconds: 6, fps: 24, dimension: '1280x720', seed: 42 } }, outputDataConfig: { s3OutputDataConfig: { s3Uri: 's3://' + this.bucket + '/users/' + userId + '/' + id + '/' } } }));
    if (!result.invocationArn) throw new Error('No video job was returned'); return result.invocationArn;
  }
  async status(userId: string, id: string, arn: string) {
    const result = await this.bedrock.send(new GetAsyncInvokeCommand({ invocationArn: arn }));
    if (result.status === 'Failed') return { status: 'failed' as const };
    if (result.status !== 'Completed') return { status: 'queued' as const };
    const uri = result.outputDataConfig?.s3OutputDataConfig?.s3Uri || '';
    const prefix = 's3://' + this.bucket + '/users/' + userId + '/' + id + '/';
    if (!uri.startsWith(prefix)) throw new Error('Unexpected video output location');
    const key = uri.slice(('s3://' + this.bucket + '/').length).replace(/\/$/, '') + '/output.mp4';
    const url = await getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: 300 });
    return { status: 'ready' as const, url };
  }
  async deleteUser(userId: string) {
    let continuation: string | undefined;
    do {
      const result = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: 'users/' + userId + '/', ContinuationToken: continuation }));
      if (result.Contents?.length) await this.s3.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: result.Contents.map(item => ({ Key: item.Key! })) } }));
      continuation = result.NextContinuationToken;
    } while (continuation);
  }
}
export function storyboard(title: string, prompt: string): Scene[] {
  const parts = prompt.split(/[.!?\n]+/).map(part => part.trim()).filter(Boolean);
  const body = (parts[0] || prompt).slice(0, 140);
  return [{ heading: title, body, visual: 'orbit' }, { heading: 'Make the idea click', body: (parts[1] || 'Break the concept into one small step. Add an example that makes it easier to remember.').slice(0, 140), visual: 'steps' }, { heading: 'Now try it yourself', body: (parts[2] || 'Apply this idea in a small project, explain what you learned, and keep building.').slice(0, 140), visual: 'code' }];
}
