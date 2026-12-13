import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown, expected?: number | 'absent'): Promise<boolean>;
  take<T>(key: string): Promise<T | undefined>;
  remove(key: string): Promise<void>;
  reserveQuota(key: string, limit: number, expiresAt: number): Promise<boolean>;
}
export class MemoryStore implements Store {
  records = new Map<string, unknown>();
  quotas = new Map<string, number>();
  async get<T>(key: string) { return structuredClone(this.records.get(key)) as T | undefined; }
  async put(key: string, value: unknown, expected?: number | 'absent') {
    const existing = this.records.get(key) as { revision?: number } | undefined;
    if (expected === 'absent' && existing !== undefined) return false;
    if (typeof expected === 'number' && existing?.revision !== expected) return false;
    this.records.set(key, structuredClone(value)); return true;
  }
  async take<T>(key: string) { const value = structuredClone(this.records.get(key)) as T | undefined; this.records.delete(key); return value; }
  async remove(key: string) { this.records.delete(key); }
  async reserveQuota(key: string, limit: number) { const count = this.quotas.get(key) || 0; if (count >= limit || limit <= 0) return false; this.quotas.set(key, count + 1); return true; }
}
export class DynamoStore implements Store {
  client = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
  constructor(private table: string) {}
  async get<T>(key: string) { const result = await this.client.send(new GetCommand({ TableName: this.table, Key: { pk: key }, ConsistentRead: true })); return result.Item?.payload as T | undefined; }
  async put(key: string, value: unknown, expected?: number | 'absent') {
    const data = value as { revision?: number; expiresAt?: number };
    try {
      await this.client.send(new PutCommand({ TableName: this.table, Item: { pk: key, payload: value, revision: data.revision || 0, expiresAt: data.expiresAt },
        ...(expected === 'absent' ? { ConditionExpression: 'attribute_not_exists(pk)' } : typeof expected === 'number' ? { ConditionExpression: 'revision = :revision', ExpressionAttributeValues: { ':revision': expected } } : {}) }));
      return true;
    } catch (error) { if ((error as Error).name === 'ConditionalCheckFailedException') return false; throw error; }
  }
  async take<T>(key: string) { const result = await this.client.send(new DeleteCommand({ TableName: this.table, Key: { pk: key }, ReturnValues: 'ALL_OLD' })); return result.Attributes?.payload as T | undefined; }
  async remove(key: string) { await this.client.send(new DeleteCommand({ TableName: this.table, Key: { pk: key } })); }
  async reserveQuota(key: string, limit: number, expiresAt: number) {
    if (limit <= 0) return false;
    try { await this.client.send(new UpdateCommand({ TableName: this.table, Key: { pk: 'QUOTA#' + key }, UpdateExpression: 'SET #count = if_not_exists(#count, :zero) + :one, expiresAt = :expiry', ConditionExpression: 'attribute_not_exists(#count) OR #count < :limit', ExpressionAttributeNames: { '#count': 'count' }, ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':limit': limit, ':expiry': expiresAt } })); return true; }
    catch (error) { if ((error as Error).name === 'ConditionalCheckFailedException') return false; throw error; }
  }
}
