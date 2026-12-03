const AsyncManager = require('../singleton/AsyncManager');
const Constants = require('../../data/constants');
const config = require('./../../config.json');

const REQUEST_TIMEOUT_MS = 15_000;

const getToken = async (code) => {
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID,
    client_secret: process.env.GITHUB_CLIENT_SECRET,
    code: code,
  });

  const response = await fetch(Constants.GIT.URL.ACCESS_TOKEN, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
    },
    body: params,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = await response.json();

  if (!data.access_token) {
    throw new Error(`GitHub token exchange failed: ${data.error || response.status}`);
  }

  return data.access_token;
};

const getGithubUserInfo = async (token) => {
  const query = `
  {
    viewer {
      login
      contributionsCollection(
        organizationID: "${config.github.orgaid}"
      ) {
        pullRequestContributionsByRepository {
          contributions(first: 100) {
            nodes {
              occurredAt
              pullRequest { state }
            }
          }
          repository { name }
        }
        commitContributionsByRepository {
          contributions(first: 100) {
            nodes {
              occurredAt
              commitCount
            }
          }
          repository { name }
        }
      }
    }
  }
  `;

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const response = await fetch(Constants.GIT.URL.GRAPHQL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const result = await response.json();

  if (!response.ok || result.errors || !result.data?.viewer) {
    throw new Error(`GitHub GraphQL request failed: ${result.errors?.[0]?.message || result.message || response.status}`);
  }

  return result;
};

const calculateTotalCounts = (contributions) => {
  const totalCounts = {};

  contributions.forEach((repo) => {
    const repositoryName = repo.repository.name;

    if (!totalCounts[repositoryName]) {
      totalCounts[repositoryName] = { commitCount: 0, pullRequestCount: 0 };
    }

    repo.contributions.nodes.forEach((contribution) => {
      totalCounts[repositoryName].commitCount += contribution.commitCount || 0;
    });

    repo.contributions.nodes.forEach((contribution) => {
      if (contribution.pullRequest && contribution.pullRequest.state === 'MERGED') {
        totalCounts[repositoryName].pullRequestCount += 1;
      }
    });
  });

  return totalCounts;
};

const filterCommits = (data) => {
  const totalCounts = calculateTotalCounts(data.pullRequestContributionsByRepository.concat(data.commitContributionsByRepository));

  const contributionsList = Object.entries(totalCounts).map(([repository, counts]) => ({
    repository,
    commitCount: counts.commitCount,
    pullRequestCount: counts.pullRequestCount
  }));

  const totalPullRequests = contributionsList.reduce((total, contribution) => total + contribution.pullRequestCount, 0);
  const totalCommitContributions = contributionsList.reduce((total, contribution) => total + contribution.commitCount, 0);

  return {
    contributions: contributionsList,
    totalPullRequests,
    totalCommitContributions
  };
};

const checkOpenContributor = async (data, code) => {
  try {
    const token = await getToken(code);
    const graphQlInfo = await getGithubUserInfo(token);

    const resolvePacket = {
      name: graphQlInfo.data.viewer.login,
      github: filterCommits(graphQlInfo.data.viewer.contributionsCollection)
    };

    AsyncManager.resolveAction(data.awaitCodeId, resolvePacket);
  } catch (err) {
    console.log(`[OAuth::GitHub] Open contributor check failed: ${err?.message}`, Constants.CONSOLE.ERROR);
    AsyncManager.resolveAction(data.awaitCodeId, { error: true });
  }
};

module.exports = { checkOpenContributor };