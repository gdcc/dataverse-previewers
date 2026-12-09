function withoutTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function addSearchParam(url, name, value) {
  if (value) {
    const parsed = new URL(url);
    parsed.searchParams.set(name, value);
    return parsed.toString();
  }
  return url;
}

async function resolveCallback(url) {
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) {
    throw new Error(`Dataverse callback failed (${response.status})`);
  }

  const body = await response.json();
  const data = body?.data;
  const signedUrl = data?.signedUrls?.find(
    (entry) => entry.name === 'retrieveFileContents',
  )?.signedUrl;

  if (!signedUrl) {
    throw new Error('Dataverse did not return a signed file URL.');
  }

  return {
    url: signedUrl,
    fileId: data?.queryParameters?.fileid ?? '',
  };
}

export async function resolveDataverseFile(search = window.location.search) {
  const params = new URLSearchParams(search);
  const callback = params.get('callback');

  if (callback) {
    try {
      return await resolveCallback(atob(callback));
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Could not decode the Dataverse callback.');
    }
  }

  /* Fallback to direct siteUrl and fileid parameters if callback is not provided. */

  const siteUrl = withoutTrailingSlash(params.get('siteUrl') ?? '');
  const fileId = params.get('fileid') ?? '';
  if (!siteUrl || !fileId) {
    throw new Error('This preview requires the Dataverse siteUrl and fileid parameters.');
  }

  let url = `${siteUrl}/api/access/datafile/${encodeURIComponent(fileId)}?gbrecs=true`;
  const apiToken = params.get('apiToken') ?? params.get('key') ?? '';
  url = addSearchParam(url, 'key', apiToken);
  return {
    url,
    fileId,
  };
}

export async function fetchDataverseText() {
  const file = await resolveDataverseFile();

  /* get the file contents (text)*/
  const response = await fetch(file.url, { credentials: 'include' });
  if (!response.ok) {
    throw new Error(`Could not retrieve the RDF file (${response.status}).`);
  }

  const text = await response.text();
  const headerSize = Number.parseInt(response.headers.get('content-length') ?? '', 10);
  return {
    text,
    fileId: file.fileId,
    contentType: (response.headers.get('content-type') ?? '').split(';', 1)[0].trim(),
    size: Number.isFinite(headerSize) ? headerSize : new Blob([text]).size,
  };
}
