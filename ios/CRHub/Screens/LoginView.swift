import AuthenticationServices
import SwiftUI

struct LoginView: View {
    @State private var isWorking = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 12) {
            Spacer()
            Image("Logo")
                .resizable()
                .scaledToFit()
                .frame(width: 148, height: 148)
                .accessibilityHidden(true)
            Text("CR HUB")
                .font(.largeTitle.bold())
            Text("Kontakti, mejlovi i kampanje na jednom mestu")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Spacer()
            if let error {
                Text(error)
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
            }
            Button(action: signIn) {
                Group {
                    if isWorking {
                        ProgressView()
                    } else {
                        Text("Nastavi sa Google")
                    }
                }
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 36)
            }
            .buttonStyle(.glassProminent)
            .controlSize(.large)
            .disabled(isWorking)
        }
        .padding(.horizontal, 28)
        .padding(.bottom, 20)
        .frame(maxWidth: 480)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background {
            // Staklo dobija smisao tek kad iza njega ima boje
            LinearGradient(
                colors: [.accentColor.opacity(0.28), Color("Background").opacity(0)],
                startPoint: .bottom,
                endPoint: .center
            )
            .background(Color("Background"))
            .ignoresSafeArea()
        }
    }

    private func signIn() {
        isWorking = true
        error = nil
        Task {
            defer { isWorking = false }
            do {
                try await Session.shared.signIn()
                await AppModel.shared.signedIn()
                error = AppModel.shared.session == nil ? AppModel.shared.sessionError : nil
            } catch ASWebAuthenticationSessionError.canceledLogin {
                // Prozor je zatvoren; nema šta da se javi
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
