import { describe, it, expect } from 'vitest';
import { EMPTY_SHA256, awsEncode, listUrl, objectUrl, parseListResponse, s3ErrorText, signRequest } from '../s3';

// AWS's documented Signature Version 4 examples for S3 (the "examplebucket" requests).
const credentials = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const now = new Date('2013-05-24T00:00:00Z');

describe('signRequest', () => {
  it('signs a GET object as AWS documents it', () => {
    const headers = signRequest({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { range: 'bytes=0-9' },
      payloadHash: EMPTY_SHA256,
      credentials,
      region: 'us-east-1',
      now
    });
    expect(headers['authorization']).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, '
      + 'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, '
      + 'Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'
    );
    expect(headers['x-amz-date']).toBe('20130524T000000Z');
    expect(headers['host']).toBeUndefined();
  });

  it('signs a list request, sorting the query', () => {
    const headers = signRequest({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'),
      payloadHash: EMPTY_SHA256,
      credentials,
      region: 'us-east-1',
      now
    });
    expect(headers['authorization']).toContain('Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });
});

describe('urls', () => {
  it('encodes keys but keeps their slashes', () => {
    expect(awsEncode('a b/c+d', true)).toBe('a%20b/c%2Bd');
    expect(objectUrl('https://fly.storage.tigris.dev/', 'my-bucket', 'remry/keys.json').href)
      .toBe('https://fly.storage.tigris.dev/my-bucket/remry/keys.json');
  });

  it('lists with a prefix and a continuation token', () => {
    const url = listUrl('https://s3.example.com', 'b', 'remry/objects/', 'tok');
    expect(url.searchParams.get('list-type')).toBe('2');
    expect(url.searchParams.get('prefix')).toBe('remry/objects/');
    expect(url.searchParams.get('continuation-token')).toBe('tok');
  });
});

describe('parseListResponse', () => {
  it('reads keys, sizes, dates and the next page', () => {
    const xml = `<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated>
      <Contents><Key>a&amp;b</Key><LastModified>2026-01-02T03:04:05.000Z</LastModified><Size>12</Size></Contents>
      <Contents><Key>c</Key><Size>0</Size></Contents>
      <NextContinuationToken>next+1</NextContinuationToken></ListBucketResult>`;
    const page = parseListResponse(xml);
    expect(page.objects).toEqual([
      { key: 'a&b', size: 12, lastModified: new Date('2026-01-02T03:04:05.000Z') },
      { key: 'c', size: 0, lastModified: null }
    ]);
    expect(page.next).toBe('next+1');
  });

  it('has no next page when not truncated', () => {
    expect(parseListResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>').next).toBeNull();
  });
});

describe('s3ErrorText', () => {
  it('says what to check', () => {
    expect(s3ErrorText(403, '<Error><Code>AccessDenied</Code><Message>Denied</Message></Error>'))
      .toBe('The bucket answered 403 (AccessDenied: Denied). Check the access key, its secret and that the key may use this bucket.');
  });
});
