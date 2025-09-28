document.addEventListener('DOMContentLoaded', function() {
	// Boutons de suppression
	const deleteBtns = document.querySelectorAll('.delete-btn');
	deleteBtns.forEach(btn => {
		btn.addEventListener('click', function(e) {
			e.preventDefault();
			const id = this.getAttribute('data-id');
			if (confirm('Êtes-vous sûr de vouloir supprimer ce prélèvement ?')) {
				const form = document.createElement('form');
				form.method = 'POST';
				form.action = `/archiviste/prelevements/${id}/delete`;
				document.body.appendChild(form);
				form.submit();
			}
		});
	});

	// Boutons de réintégration
	const reintegrerBtns = document.querySelectorAll('.reintegrer-btn');
	reintegrerBtns.forEach(btn => {
		btn.addEventListener('click', function() {
			const id = this.getAttribute('data-id');
			if (confirm('Êtes-vous sûr de vouloir réintégrer ce prélèvement ?')) {
				const form = document.createElement('form');
				form.method = 'POST';
				form.action = `/archiviste/prelevements/${id}/reintegrer`;
				document.body.appendChild(form);
				form.submit();
			}
		});
	});
});




