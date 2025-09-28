export function requireAuth (req, res, next) {
	if (!req.session.user) return res.redirect('/login')
	next()
}

export function requireRole (role) {
	return (req, res, next) => {
		if (!req.session.user) return res.redirect('/login')
		const group = req.session.user.group
		if (Array.isArray(group)) {
			if (!group.includes(role)) return res.status(403).send('Accès refusé')
		} else {
			if (group !== role) return res.status(403).send('Accès refusé')
		}
		next()
	}
}

export function requireAnyRole (...roles) {
	return (req, res, next) => {
		if (!req.session.user) return res.redirect('/login')
		const group = req.session.user.group
		const allowed = Array.isArray(group)
			? group.some(g => roles.includes(g))
			: roles.includes(group)
		if (!allowed) return res.status(403).send('Accès refusé')
		next()
	}
}


