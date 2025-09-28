function openPrelevementModal(idReservation, idDossier, idUser) {
	document.getElementById('prelevementIdReservation').value = idReservation;
	document.getElementById('prelevementIdDossier').value = idDossier;
	document.getElementById('prelevementIdUser').value = idUser;
	document.getElementById('dureePrelevement').value = '';
	document.getElementById('prelevementModal').style.display = 'flex';
}

function closePrelevementModal() {
	document.getElementById('prelevementModal').style.display = 'none';
}

function confirmPrelevement() {
	const form = document.getElementById('prelevementForm');
	const formData = new FormData(form);
	
	const duree = parseInt(formData.get('duree'));
	if (!duree || duree <= 0) {
		alert('Veuillez entrer une durée valide (nombre de jours > 0)');
		return;
	}
	
	// Créer un formulaire pour l'envoi POST
	const submitForm = document.createElement('form');
	submitForm.method = 'POST';
	submitForm.action = '/archiviste/reservations/prelever-individuel';
	
	// Ajouter les champs
	const fields = ['id_reservation', 'id_dossier', 'id_user', 'duree'];
	fields.forEach(field => {
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = field;
		input.value = formData.get(field);
		submitForm.appendChild(input);
	});
	
	document.body.appendChild(submitForm);
	submitForm.submit();
}

// Event listeners
document.addEventListener('DOMContentLoaded', function() {
	// Boutons de prélèvement
	const prelevementBtns = document.querySelectorAll('.prelevement-btn');
	prelevementBtns.forEach(btn => {
		btn.addEventListener('click', function(e) {
			e.preventDefault();
			const idReservation = this.getAttribute('data-reservation');
			const idDossier = this.getAttribute('data-dossier');
			const idUser = this.getAttribute('data-user');
			openPrelevementModal(idReservation, idDossier, idUser);
		});
	});

	// Bouton fermer modal
	const closeBtn = document.getElementById('closePrelevementModal');
	if (closeBtn) {
		closeBtn.addEventListener('click', closePrelevementModal);
	}

	// Bouton annuler
	const cancelBtn = document.getElementById('cancelPrelevement');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', closePrelevementModal);
	}

	// Bouton confirmer
	const confirmBtn = document.getElementById('confirmPrelevement');
	if (confirmBtn) {
		confirmBtn.addEventListener('click', confirmPrelevement);
	}

	// Fermer le modal en cliquant à l'extérieur
	const modal = document.getElementById('prelevementModal');
	if (modal) {
		modal.addEventListener('click', function(e) {
			if (e.target === this) {
				closePrelevementModal();
			}
		});
	}
});
