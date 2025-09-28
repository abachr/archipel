console.log('Script correspondant_dossier_detail.js chargé');

document.addEventListener('DOMContentLoaded', function() {
	console.log('DOMContentLoaded déclenché dans correspondant_dossier_detail.js');
	
	const modal = document.getElementById('addDocumentModal');
	const addBtn = document.getElementById('addDocumentBtn');
	const cancelBtn = document.getElementById('cancelAddDocument');
	const form = document.getElementById('addDocumentForm');
	
	console.log('Éléments trouvés:');
	console.log('- modal:', modal);
	console.log('- addBtn:', addBtn);
	console.log('- cancelBtn:', cancelBtn);
	console.log('- form:', form);
	
	// Vérifier si les éléments existent avant d'ajouter les event listeners
	if (addBtn && modal) {
		console.log('Ajout des event listeners pour le bouton Ajouter document');
		
		// Effets hover pour le bouton principal
		addBtn.addEventListener('mouseenter', function() {
			this.style.backgroundColor = '#0b5ed7';
		});
		addBtn.addEventListener('mouseleave', function() {
			this.style.backgroundColor = '#0d6efd';
		});
		
		// Ouvrir le modal
		addBtn.addEventListener('click', function() {
			console.log('Clic sur le bouton Ajouter document');
			modal.style.display = 'flex';
			document.body.style.overflow = 'hidden';
		});
	} else {
		console.log('Bouton ou modal non trouvé');
	}
	
	if (cancelBtn && modal && form) {
		// Effets hover pour le bouton Annuler
		cancelBtn.addEventListener('mouseenter', function() {
			this.style.backgroundColor = '#f9fafb';
		});
		cancelBtn.addEventListener('mouseleave', function() {
			this.style.backgroundColor = 'white';
		});
		
		// Fermer le modal
		cancelBtn.addEventListener('click', function() {
			modal.style.display = 'none';
			document.body.style.overflow = 'auto';
			form.reset();
		});
		
		// Fermer le modal en cliquant à l'extérieur
		modal.addEventListener('click', function(e) {
			if (e.target === modal) {
				modal.style.display = 'none';
				document.body.style.overflow = 'auto';
				form.reset();
			}
		});
	}
	
	if (form) {
		const submitBtn = document.getElementById('submitAddDocument');
		
		// Effets hover pour le bouton Ajouter
		if (submitBtn) {
			submitBtn.addEventListener('mouseenter', function() {
				this.style.backgroundColor = '#0b5ed7';
			});
			submitBtn.addEventListener('mouseleave', function() {
				this.style.backgroundColor = '#0d6efd';
			});
		}
		
		// Soumettre le formulaire
		form.addEventListener('submit', function(e) {
			e.preventDefault();
			
			const formData = new FormData(form);
			const dossierId = window.location.pathname.split('/').pop();
			
			console.log('Envoi du formulaire:');
			console.log('- Dossier ID:', dossierId);
			console.log('- Titre:', formData.get('intitule_document'));
			console.log('- Fichier:', formData.get('fichier_associe'));
			
			fetch(`/correspondant/dossiers/${dossierId}/documents`, {
				method: 'POST',
				body: formData
			})
			.then(response => {
				console.log('Réponse reçue:', response.status, response.statusText);
				if (response.ok) {
					console.log('Document ajouté avec succès');
					// Recharger la page pour afficher le nouveau document
					window.location.reload();
				} else {
					console.log('Erreur HTTP:', response.status);
					// Essayer de lire le message d'erreur
					response.text().then(text => {
						console.log('Message d\'erreur:', text);
						alert(`Erreur lors de l'ajout du document (${response.status}): ${text}`);
					});
				}
			})
			.catch(error => {
				console.error('Erreur de réseau:', error);
				alert('Erreur de réseau lors de l\'ajout du document: ' + error.message);
			});
		});
	}
});
