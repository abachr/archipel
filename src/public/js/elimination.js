// Fonction pour basculer toutes les cases à cocher
function toggleAll(selectAllCheckbox) {
	const checkboxes = document.querySelectorAll('.dossier-checkbox');
	checkboxes.forEach(checkbox => {
		checkbox.checked = selectAllCheckbox.checked;
	});
}

// Fonction de confirmation avant élimination
function confirmElimination() {
	const selectedCheckboxes = document.querySelectorAll('.dossier-checkbox:checked');
	
	if (selectedCheckboxes.length === 0) {
		alert('Veuillez sélectionner au moins un dossier à éliminer.');
		return false;
	}
	
	const count = selectedCheckboxes.length;
	const message = `Êtes-vous sûr de vouloir éliminer ${count} dossier(s) sélectionné(s) ?\n\nCette action changera le statut des dossiers à "ELI" et ne peut pas être annulée.`;
	
	return confirm(message);
}

// Initialisation quand le DOM est chargé
document.addEventListener('DOMContentLoaded', function() {
	const checkboxes = document.querySelectorAll('.dossier-checkbox');
	const selectAllCheckbox = document.getElementById('selectAllCheckbox');
	const eliminateBtn = document.getElementById('eliminateBtn');
	const eliminationForm = document.getElementById('eliminationForm');
	
	// Event listener pour la case "Tout sélectionner" dans l'en-tête
	if (selectAllCheckbox) {
		selectAllCheckbox.addEventListener('change', function() {
			toggleAll(this);
		});
	}
	
	// Event listener pour le bouton "Éliminer"
	if (eliminateBtn) {
		eliminateBtn.addEventListener('click', function(e) {
			if (!confirmElimination()) {
				e.preventDefault();
				return false;
			}
		});
	}
	
	// Event listener pour le formulaire
	if (eliminationForm) {
		eliminationForm.addEventListener('submit', function(e) {
			return true;
		});
	}
	
	// Event listeners pour les cases individuelles
	checkboxes.forEach((checkbox, index) => {
		checkbox.addEventListener('change', function() {
			const allChecked = Array.from(checkboxes).every(cb => cb.checked);
			const someChecked = Array.from(checkboxes).some(cb => cb.checked);
			
			if (selectAllCheckbox) {
				selectAllCheckbox.checked = allChecked;
				selectAllCheckbox.indeterminate = someChecked && !allChecked;
			}
		});
	});
});