export default {
  id: 'display-name',
  order: 15,
  codes: {
    'LC-062': ['B', 'Display names constrained by naming rules'],
    'LC-061': ['B', 'Verified account name shown with display name'],
  },
  init(ctx) {
    const reserved = /\b(trainer|admin|instructor|lecturer|moderator|principal|official)\b/i;
    ctx.displayName = {
      resolve(user, requested, sid, relation) {
        if (!requested) return user.name;
        const n = requested.trim().replace(/\s+/g, ' ');
        if (!/^[\p{L}\p{N} .'-]{2,40}$/u.test(n))
          throw new ctx.HttpError(400, 'display_name_invalid', {
            rule: "2-40 letters, numbers, space . ' -",
          });
        if (!['lead', 'co', 'admin', 'assessor'].includes(relation) && reserved.test(n))
          throw new ctx.HttpError(400, 'display_name_reserved_title');
        if (!n.toLowerCase().includes(user.name.split(' ')[0].toLowerCase()))
          throw new ctx.HttpError(400, 'display_name_must_include_first_name');
        if (
          ctx.db
            .t('memberships')
            .find(
              m =>
                m.sessionId === sid &&
                m.userId !== user.id &&
                ['active', 'disconnected', 'suspended', 'waiting'].includes(m.state) &&
                m.displayName?.toLowerCase() === n.toLowerCase(),
            )
        )
          throw new ctx.HttpError(409, 'display_name_taken');
        return n;
      },
    };
  },
};
