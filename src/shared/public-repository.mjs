// SPDX-License-Identifier: MPL-2.0
// The only user-approved release destination. Never infer it from local Git,
// the environment or an API reply. An empty value disables links and checks.
export const publicRepository = ''
export const exampleBuild = true

export function validPublicRepository(value) {
  if (typeof value !== 'string' || value.length > 140) return false
  // Deliberately accept only simple, unambiguous GitHub paths.
  return /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}\/[a-z0-9][a-z0-9_.-]{0,99}$/i.test(value)
    && !/\.git$|\.$/i.test(value)
}
